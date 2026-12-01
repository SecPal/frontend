// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import React, {
  useState,
  useSyncExternalStore,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import {
  AuthContext,
  getSelectedActiveMembership,
  type AuthBootstrapRecoveryReason,
  type User,
} from "./auth-context";
import type { MembershipContext, MembershipPreference } from "@/types/api";
import { getAuthTransport } from "../services/authTransport";
import { sanitizeAuthUser } from "../services/authState";
import { NATIVE_AUTH_LOGOUT_EVENT_NAME } from "../services/nativeAuthEvents";
import {
  AuthUserPersistenceError,
  authStorage,
  type AuthStorageWriteOptions,
  type AuthUserPersistenceResult,
  type AuthVaultUnlockResult,
} from "../services/storage";
import { fetchCsrfToken, getCsrfTokenFromCookie } from "../services/csrf";
import { sessionEvents, isOnline } from "../services/sessionEvents";
import { clearTrailingSensitiveClientState } from "../lib/clientStateCleanup";
import { hasUserPermission } from "../lib/capabilities";
import { isRecoverableLazyModuleError } from "../lib/lazyModuleErrors";
import { clearActiveOfflineVaultSession } from "../lib/offlineVaultRuntime";
import { authLifecycle, type AuthLifecycleOwner } from "../lib/authLifecycle";
import { isIdentityPublicRoute } from "../lib/identityLink";
import { syncOfflineSessionAccess } from "../lib/serviceWorkerSession";
import { resetPrefetchCache } from "../hooks/usePrefetch";
import {
  AUTH_LOGOUT_BARRIER_KEY,
  AUTH_USER_REVALIDATION_REQUIRED_KEY,
  AUTH_VAULT_STORAGE_KEY,
  AUTH_VAULT_LOCK_KEY,
} from "../lib/offlineVaultKeys";
import { getSensitiveUiState } from "../lib/sensitiveUiState";
import { getMembershipUiAuthorization } from "../services/uiAuthorizationApi";
import { useBoundUiAuthorization } from "../hooks/useBoundUiAuthorization";
import { useNativeMembershipContext } from "../hooks/useNativeMembershipContext";

export const BOOTSTRAP_REVALIDATION_TIMEOUT_MS = 3500;

async function isNetworkAvailableWithinBootstrapTimeout(
  isNetworkAvailable: () => Promise<boolean>
): Promise<boolean> {
  let timeoutId: ReturnType<typeof globalThis.setTimeout> | null = null;

  try {
    return await Promise.race([
      isNetworkAvailable(),
      new Promise<boolean>((resolve) => {
        timeoutId = globalThis.setTimeout(
          () => resolve(false),
          BOOTSTRAP_REVALIDATION_TIMEOUT_MS
        );
      }),
    ]);
  } finally {
    if (timeoutId !== null) {
      globalThis.clearTimeout(timeoutId);
    }
  }
}

async function readStoredUserWithinBootstrapTimeout(
  owner: AuthLifecycleOwner
): Promise<
  { status: "completed"; user: User | null } | { status: "timed-out" }
> {
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof globalThis.setTimeout> | null = null;

  try {
    return await Promise.race([
      authStorage
        .getUser({ signal: controller.signal, owner })
        .then((user) => ({
          status: "completed" as const,
          user,
        })),
      new Promise<{ status: "timed-out" }>((resolve) => {
        timeoutId = globalThis.setTimeout(() => {
          resolve({ status: "timed-out" });
          controller.abort();
        }, BOOTSTRAP_REVALIDATION_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timeoutId !== null) {
      globalThis.clearTimeout(timeoutId);
    }
  }
}

async function loadOfflineVaultModule() {
  return await import("../lib/offlineVault");
}

async function loadAnalyticsModule() {
  return await import("../lib/analytics");
}

function readVaultPublication(
  value: string | null
): Record<string, unknown> | null {
  if (value === null) {
    return null;
  }

  try {
    const envelope: unknown = JSON.parse(value);
    return typeof envelope === "object" && envelope !== null
      ? (envelope as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function shouldBootstrapBrowserSessionWithoutStoredUser(
  authTransportKind: string,
  hasLogoutBarrier: boolean
): boolean {
  if (authTransportKind !== "browser-session" || hasLogoutBarrier) {
    return false;
  }

  if (!isOnline() || typeof window === "undefined") {
    return false;
  }

  const normalizedPathname =
    window.location.pathname !== "/" && window.location.pathname.endsWith("/")
      ? window.location.pathname.slice(0, -1)
      : window.location.pathname;

  if (
    normalizedPathname === "/login" ||
    normalizedPathname === "/source" ||
    normalizedPathname === "/invitations/accept"
  ) {
    return getCsrfTokenFromCookie() !== null;
  }

  if (isIdentityPublicRoute(normalizedPathname)) {
    return false;
  }

  return true;
}

function shouldBootstrapSessionWithoutStoredUser(
  authTransportKind: string,
  hasLogoutBarrier: boolean
): boolean {
  return authTransportKind === "native-bridge"
    ? !hasLogoutBarrier
    : shouldBootstrapBrowserSessionWithoutStoredUser(
        authTransportKind,
        hasLogoutBarrier
      );
}

function shouldTreatBootstrapFailureWithoutStoredUserAsLoggedOut(
  clearSensitiveStateOnInvalidSession: boolean,
  authTransportKind: string
): boolean {
  return (
    authTransportKind === "browser-session" &&
    !clearSensitiveStateOnInvalidSession &&
    getCsrfTokenFromCookie() === null
  );
}

function createConfirmedBootstrapSessionError(error: unknown): Error {
  const wrappedError =
    error instanceof Error
      ? error
      : new Error("Persisting confirmed bootstrap session failed.");
  Object.defineProperty(wrappedError, "__confirmedBootstrapSession", {
    value: true,
    configurable: true,
  });
  return wrappedError;
}

function isConfirmedBootstrapSessionError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "__confirmedBootstrapSession" in error &&
    (error as { __confirmedBootstrapSession?: unknown })
      .__confirmedBootstrapSession === true
  );
}

function getBootstrapErrorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return null;
  }

  const code = (error as { code?: unknown }).code;

  return typeof code === "string" && code.trim().length > 0 ? code : null;
}

function getBootstrapErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === "string") {
    return error;
  }

  return "";
}

function getBootstrapErrorStatus(error: unknown): number | null {
  if (typeof error !== "object" || error === null || !("status" in error)) {
    return null;
  }

  const status = (error as { status?: unknown }).status;

  return typeof status === "number" && Number.isFinite(status) ? status : null;
}

function isInvalidBootstrapSessionError(error: unknown): boolean {
  const status = getBootstrapErrorStatus(error);

  if (status === 401) {
    return true;
  }

  const code = getBootstrapErrorCode(error)?.toUpperCase();

  if (code === "HTTP_401" || code === "NO_STORED_TOKEN") {
    return true;
  }

  const message = getBootstrapErrorMessage(error).toLowerCase();

  return (
    message.includes("401") ||
    message.includes("unauthorized") ||
    message.includes("unauthenticated") ||
    message.includes("no stored token") ||
    message.includes("android auth token is not available")
  );
}

function isOfflineBootstrapError(error: unknown): boolean {
  const code = getBootstrapErrorCode(error)?.toUpperCase();

  if (code === "NETWORK_OFFLINE") {
    return true;
  }

  const message = getBootstrapErrorMessage(error).toLowerCase();

  return (
    message.includes("active internet connection") ||
    message.includes("network offline")
  );
}

function isRetriableBootstrapError(error: unknown): boolean {
  const status = getBootstrapErrorStatus(error);

  if (status !== null) {
    return status === 408 || status === 429 || status >= 500;
  }

  const code = getBootstrapErrorCode(error)?.toUpperCase();

  if (code === "NETWORK_ERROR") {
    return true;
  }

  if (code?.startsWith("HTTP_")) {
    const statusFromCode = Number.parseInt(code.slice("HTTP_".length), 10);

    return (
      Number.isFinite(statusFromCode) &&
      (statusFromCode === 408 ||
        statusFromCode === 429 ||
        statusFromCode >= 500)
    );
  }

  const message = getBootstrapErrorMessage(error).toLowerCase();

  if (
    message.includes("failed to fetch") ||
    message.includes("load failed") ||
    message.includes("networkerror") ||
    message.includes("network error") ||
    message.includes("timeout") ||
    message.includes("timed out")
  ) {
    return true;
  }

  // At this point every known retriable signal (HTTP status, HTTP_ code,
  // network-error message) has been checked and not matched. A generic Error
  // (e.g. "Network down" from a transport library) is treated as potentially
  // transient and allowed to retry once. Deterministic client/configuration
  // failures should not retry.
  return !(
    error instanceof Error &&
    (error.name === "AuthApiError" ||
      error.name === "ApiBaseUrlConfigurationError")
  );
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const authTransport = useMemo(() => getAuthTransport(), []);
  const [user, setUser] = useState<User | null>(null);
  const [membershipContext, setMembershipContext] =
    useState<MembershipContext | null>(null);
  const [isMembershipChanging, setIsMembershipChanging] = useState(false);
  const isBrowser = authTransport.kind === "browser-session";
  const browserGeneration = useSyncExternalStore(
    authLifecycle.subscribeBrowserSession,
    authLifecycle.browserSessionGeneration
  );
  const [membershipGeneration, setMembershipGeneration] = useState<
    string | null
  >(null);
  const [isVaultLocked, setIsVaultLocked] = useState(
    () => authStorage.hasVaultLock?.() === true
  );
  const [isPrivacyShielded, setIsPrivacyShielded] = useState(false);
  const [isLoading, setIsLoading] = useState(() => {
    if ((isBrowser && !isOnline()) || authStorage.hasVaultLock?.()) {
      return false;
    }

    if (!authStorage.hasStoredUser()) {
      return shouldBootstrapSessionWithoutStoredUser(
        authTransport.kind,
        authStorage.hasLogoutBarrier()
      );
    }

    return true;
  });
  const [bootstrapRecoveryReason, setBootstrapRecoveryReason] =
    useState<AuthBootstrapRecoveryReason | null>(null);
  const [bootstrapRetryKey, setBootstrapRetryKey] = useState(0);
  const shouldResetPrefetchCacheAfterStorageMismatchRef = useRef(false);
  const hasAutomaticallyRetriedBootstrapRef = useRef(false);
  const hasLogoutBarrierRef = useRef(authStorage.hasLogoutBarrier());

  const invalidateBootstrapRevalidation = useCallback(() => {
    authLifecycle.begin("invalidate");
    setMembershipContext(null);
    setIsMembershipChanging(false);
  }, []);

  const syncOfflineAuthState = useCallback(
    (
      shouldAllowOfflineSessionAccess: boolean,
      options?: { redirectOpenClients?: boolean }
    ) => {
      const syncPromise =
        options === undefined
          ? syncOfflineSessionAccess(shouldAllowOfflineSessionAccess)
          : syncOfflineSessionAccess(shouldAllowOfflineSessionAccess, options);

      void syncPromise.catch((error: unknown) => {
        console.warn("Failed to synchronize offline auth state:", error);
      });
    },
    []
  );

  const resetAnalyticsState = useCallback(async (isCurrent: () => boolean) => {
    try {
      const { analytics } = await loadAnalyticsModule();

      if (!analytics || !isCurrent()) {
        return;
      }

      await analytics.resetForLogout();
    } catch (error: unknown) {
      console.warn("Failed to reset analytics state during logout:", error);
    }
  }, []);

  const persistAuthenticatedUser = useCallback(
    async (
      nextUser: User,
      options: AuthStorageWriteOptions = {}
    ): Promise<AuthUserPersistenceResult> => {
      const isCurrent = () =>
        (options.owner === undefined || authLifecycle.owns(options.owner)) &&
        (options.shouldCommit?.() ?? true);
      if (!isCurrent()) {
        return { status: "superseded" };
      }
      const revalidationOwnerToken =
        authStorage.getUserRevalidationOwnerToken();

      if (
        authTransport.kind === "browser-session" &&
        getCsrfTokenFromCookie() === null
      ) {
        await fetchCsrfToken();
        const { rememberCurrentAuthVaultKeyMaterial } =
          await loadOfflineVaultModule();
        if (!isCurrent()) {
          return { status: "superseded" };
        }
        rememberCurrentAuthVaultKeyMaterial();
      }

      const persistenceResult = await authStorage.setUser(nextUser, options);

      if (persistenceResult.status === "persisted" && isCurrent()) {
        authStorage.completeUserRevalidation(revalidationOwnerToken);
      }

      return persistenceResult;
    },
    [authTransport.kind]
  );

  const syncBarrierStateFromStorage = useCallback(() => {
    if (authStorage.hasLogoutBarrier()) {
      hasLogoutBarrierRef.current = true;
    }
    return hasLogoutBarrierRef.current;
  }, []);

  const reconcileActiveBarrierState = useCallback(() => {
    syncBarrierStateFromStorage();
    invalidateBootstrapRevalidation();
    setBootstrapRecoveryReason(null);
    setUser(null);
    setIsVaultLocked(false);
    setIsPrivacyShielded(false);
    setIsLoading(false);
    clearActiveOfflineVaultSession();
    if (authStorage.hasLogoutBarrier()) {
      resetPrefetchCache();
      syncOfflineAuthState(false, { redirectOpenClients: false });
    }
  }, [
    invalidateBootstrapRevalidation,
    syncBarrierStateFromStorage,
    syncOfflineAuthState,
  ]);

  const clearAuthenticatedState = useCallback(
    async (
      clearSensitiveState: boolean,
      options?: { redirectOpenClients?: boolean }
    ) => {
      invalidateBootstrapRevalidation();
      shouldResetPrefetchCacheAfterStorageMismatchRef.current = false;
      hasLogoutBarrierRef.current = true;
      setBootstrapRecoveryReason(null);
      setUser(null);
      setIsVaultLocked(false);
      setIsPrivacyShielded(false);
      setIsLoading(false);
      if (clearSensitiveState) {
        resetPrefetchCache();
      }

      try {
        let cleanup: Promise<void>;
        try {
          cleanup = authStorage.clear({
            sensitive: clearSensitiveState,
            trailing: async (isCurrent) => {
              await Promise.all([
                resetAnalyticsState(isCurrent),
                ...(clearSensitiveState
                  ? [clearTrailingSensitiveClientState(isCurrent)]
                  : []),
              ]);
            },
            afterTrailing: options?.redirectOpenClients
              ? () => syncOfflineAuthState(false, { redirectOpenClients: true })
              : undefined,
          });
        } finally {
          syncOfflineAuthState(false, { redirectOpenClients: false });
        }
        await cleanup;
      } catch (error) {
        console.warn(
          "Failed to clear sensitive client state during logout:",
          error
        );
      }
    },
    [invalidateBootstrapRevalidation, resetAnalyticsState, syncOfflineAuthState]
  );

  const login = useCallback(
    async (
      newUser: User,
      signInContext?: MembershipContext,
      sessionGeneration?: string
    ) => {
      const generation = isBrowser
        ? authLifecycle.browserSessionGeneration()
        : null;
      if (
        isBrowser &&
        (generation?.startsWith("pending:") ||
          (sessionGeneration !== undefined && generation !== sessionGeneration))
      ) {
        return;
      }
      const owner = authLifecycle.begin("persist");
      const isCurrentLogin = () =>
        authLifecycle.owns(owner) &&
        (!isBrowser || authLifecycle.browserSessionGeneration() === generation);

      const browserApi = isBrowser ? await import("../services/authApi") : null;
      if (!isCurrentLogin()) {
        return;
      }
      const sanitizedUser = browserApi
        ? browserApi.readBrowserIdentity(newUser)
        : sanitizeAuthUser(newUser);

      if (!sanitizedUser) {
        clearAuthenticatedState(true);
        return;
      }

      let persistenceResult: AuthUserPersistenceResult;
      let context: MembershipContext | null = null;

      try {
        if (browserApi) {
          context =
            signInContext ??
            (await browserApi.getMembershipContext(owner.signal));
        }
        persistenceResult = await persistAuthenticatedUser(sanitizedUser, {
          owner,
          shouldCommit: isCurrentLogin,
        });
      } catch (error) {
        if (!isCurrentLogin()) {
          return;
        }

        if (!(error instanceof AuthUserPersistenceError)) {
          throw error;
        }

        console.warn(
          "Secure auth persistence failed after authentication; holding routes behind recovery UI."
        );
        setUser(null);
        setIsLoading(false);
        setBootstrapRecoveryReason("network");
        syncOfflineAuthState(false);
        return;
      }

      if (persistenceResult.status === "superseded" || !isCurrentLogin()) {
        return;
      }

      hasLogoutBarrierRef.current = false;
      setBootstrapRecoveryReason(null);
      setUser(sanitizedUser);
      setMembershipContext(context);
      setMembershipGeneration(generation);
      setIsVaultLocked(false);
      setIsPrivacyShielded(false);
      setIsLoading(false);
      syncOfflineAuthState(true);
    },
    [
      clearAuthenticatedState,
      isBrowser,
      persistAuthenticatedUser,
      syncOfflineAuthState,
    ]
  );

  const selectMembership = useCallback(
    async (membershipId: string) => {
      if (!isBrowser || !user || !isOnline() || hasLogoutBarrierRef.current) {
        throw new Error("An online browser session is required.");
      }

      setIsMembershipChanging(true);
      setMembershipContext(null);
      resetPrefetchCache();

      try {
        const { value, generation } = await authLifecycle.changeBrowserSession(
          async (signal) => {
            if (
              signal.aborted ||
              hasLogoutBarrierRef.current ||
              authStorage.hasLogoutBarrier()
            ) {
              throw new DOMException("The session has ended.", "AbortError");
            }
            const api = await import("../services/authApi");
            try {
              await api.selectBrowserMembership(membershipId, signal);
            } catch (error) {
              // Resolve current server state even when the selection cannot be
              // made. The previous context must never be restored from memory.
              return { context: await api.getMembershipContext(signal), error };
            }
            return { context: await api.getMembershipContext(signal) };
          },
          {
            expectedGeneration: membershipGeneration,
            transition: "membership",
          }
        );

        if (
          !hasLogoutBarrierRef.current &&
          authLifecycle.browserSessionGeneration() === generation
        ) {
          setMembershipGeneration(generation);
          setMembershipContext(value.context);
          syncOfflineAuthState(true);
        }
        if ("error" in value) {
          throw value.error;
        }
      } finally {
        setIsMembershipChanging(false);
      }
    },
    [isBrowser, membershipGeneration, syncOfflineAuthState, user]
  );

  const setMembershipPreference = useCallback(
    async (preference: MembershipPreference) => {
      if (!isBrowser || !user || !isOnline() || hasLogoutBarrierRef.current) {
        throw new Error("An online browser session is required.");
      }

      const isCurrent = authLifecycle.observeAuthenticatedGeneration();
      const api = await import("../services/authApi");
      await api.updateMembershipPreference(preference);
      const context = await api.getMembershipContext();
      if (isCurrent()) {
        setMembershipContext(context);
      }
    },
    [isBrowser, user]
  );

  const logout = useCallback(
    () => clearAuthenticatedState(true, { redirectOpenClients: true }),
    [clearAuthenticatedState]
  );

  const handleNativeLogout = useCallback(
    () => clearAuthenticatedState(true, { redirectOpenClients: false }),
    [clearAuthenticatedState]
  );

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const handleNativeLogoutEvent = () => {
      void handleNativeLogout();
    };

    window.addEventListener(
      NATIVE_AUTH_LOGOUT_EVENT_NAME,
      handleNativeLogoutEvent
    );

    return () => {
      window.removeEventListener(
        NATIVE_AUTH_LOGOUT_EVENT_NAME,
        handleNativeLogoutEvent
      );
    };
  }, [handleNativeLogout]);

  const enterLockedVaultState = useCallback(() => {
    clearActiveOfflineVaultSession();
    setBootstrapRecoveryReason(null);
    setUser(null);
    setIsPrivacyShielded(false);
    setIsVaultLocked(true);
    setIsLoading(false);
    // Vault lock is a recoverable local state, so keep offline session access enabled.
    syncOfflineAuthState(true);
  }, [syncOfflineAuthState]);

  const lock = useCallback(() => {
    authStorage.lockVault();
    if (authStorage.hasLogoutBarrier()) {
      reconcileActiveBarrierState();
      return;
    }
    enterLockedVaultState();
  }, [enterLockedVaultState, reconcileActiveBarrierState]);

  const reconcileVaultUnlockLogoutBarrier = useCallback(() => {
    if (!hasLogoutBarrierRef.current && !syncBarrierStateFromStorage()) {
      return false;
    }

    reconcileActiveBarrierState();
    return true;
  }, [reconcileActiveBarrierState, syncBarrierStateFromStorage]);

  const preserveLockedVault = useCallback(() => {
    if (reconcileVaultUnlockLogoutBarrier()) {
      return;
    }

    enterLockedVaultState();
  }, [enterLockedVaultState, reconcileVaultUnlockLogoutBarrier]);

  const applyVaultUnlockResult = useCallback(
    (result: AuthVaultUnlockResult): boolean => {
      if (reconcileVaultUnlockLogoutBarrier()) {
        return false;
      }

      if (result.status === "empty") {
        clearAuthenticatedState(true);
        return false;
      }

      if (result.status === "unavailable") {
        preserveLockedVault();
        return false;
      }

      hasLogoutBarrierRef.current = false;
      setBootstrapRecoveryReason(null);
      invalidateBootstrapRevalidation();
      setUser(isBrowser ? null : result.user);
      setIsVaultLocked(false);
      setIsPrivacyShielded(false);
      setIsLoading(isBrowser);
      if (isBrowser) {
        setBootstrapRetryKey((currentValue) => currentValue + 1);
      } else {
        syncOfflineAuthState(true);
      }
      return true;
    },
    [
      clearAuthenticatedState,
      invalidateBootstrapRevalidation,
      isBrowser,
      preserveLockedVault,
      reconcileVaultUnlockLogoutBarrier,
      syncOfflineAuthState,
    ]
  );

  const unlock = useCallback(async (): Promise<boolean> => {
    const unlockOwner = authLifecycle.begin("unlock");
    setIsLoading(true);

    try {
      const result = await authStorage.unlockVault(unlockOwner);

      if (!authLifecycle.owns(unlockOwner)) {
        return false;
      }

      return applyVaultUnlockResult(result);
    } catch (error) {
      if (!authLifecycle.owns(unlockOwner)) {
        return false;
      }

      console.error("Failed to unlock offline vault:", error);
      preserveLockedVault();
      return false;
    }
  }, [applyVaultUnlockResult, preserveLockedVault]);

  const showPrivacyShield = useCallback(() => {
    if (isVaultLocked) {
      return;
    }

    setIsPrivacyShielded(true);
  }, [isVaultLocked]);

  const hidePrivacyShield = useCallback(() => {
    setIsPrivacyShielded(false);
  }, []);

  const recoverBrowserSession = useCallback((generation: string) => {
    return authLifecycle.changeBrowserSession(async () => undefined, {
      expectedGeneration: generation,
    });
  }, []);

  const reportBrowserCleanupFailure = useCallback((generation: string) => {
    if (
      !isOnline() ||
      authStorage.hasLogoutBarrier() ||
      authLifecycle.browserSessionGeneration() !== generation
    ) {
      return;
    }
    setBootstrapRecoveryReason("network");
    setIsMembershipChanging(false);
    setIsLoading(false);
  }, []);

  const retryBootstrap = useCallback(() => {
    const restart = () => {
      hasAutomaticallyRetriedBootstrapRef.current = false;
      setBootstrapRecoveryReason(null);
      setIsLoading(true);
      setBootstrapRetryKey((currentValue) => currentValue + 1);
    };

    if (authTransport.kind === "browser-session") {
      invalidateBootstrapRevalidation();
      setUser(null);
      if (!isOnline()) {
        setBootstrapRecoveryReason(null);
        setIsLoading(false);
        return;
      }
    }

    if (
      (authTransport.kind === "native-bridge" && hasLogoutBarrierRef.current) ||
      authStorage.hasLogoutBarrier()
    ) {
      setBootstrapRecoveryReason(null);
      setIsLoading(false);
      return;
    }

    if (authTransport.kind === "browser-session") {
      const generation = authLifecycle.browserSessionGeneration();
      if (generation?.startsWith("pending:")) {
        void recoverBrowserSession(generation).then(restart, () =>
          reportBrowserCleanupFailure(generation)
        );
        return;
      }
    }

    restart();
  }, [
    authTransport.kind,
    invalidateBootstrapRevalidation,
    recoverBrowserSession,
    reportBrowserCleanupFailure,
  ]);

  const revalidateSessionAfterStorageMismatch = useCallback(() => {
    const hasLogoutBarrier =
      hasLogoutBarrierRef.current || syncBarrierStateFromStorage();

    if (hasLogoutBarrier) {
      reconcileActiveBarrierState();
      return;
    }

    const shouldRevalidate =
      authTransport.kind === "native-bridge" ||
      (isOnline() &&
        shouldBootstrapBrowserSessionWithoutStoredUser(
          authTransport.kind,
          hasLogoutBarrier
        ));

    if (shouldRevalidate) {
      shouldResetPrefetchCacheAfterStorageMismatchRef.current = true;
      hasLogoutBarrierRef.current = false;
      hasAutomaticallyRetriedBootstrapRef.current = false;
      invalidateBootstrapRevalidation();
      setBootstrapRecoveryReason(null);
      setIsVaultLocked(false);
      setIsLoading(true);
      setBootstrapRetryKey((currentValue) => currentValue + 1);
      return;
    }

    shouldResetPrefetchCacheAfterStorageMismatchRef.current = false;
    resetPrefetchCache();
    hasLogoutBarrierRef.current = false;
    setBootstrapRecoveryReason(null);
    setUser(null);
    setIsVaultLocked(false);
    setIsLoading(false);
    syncOfflineAuthState(false);
  }, [
    authTransport.kind,
    invalidateBootstrapRevalidation,
    reconcileActiveBarrierState,
    syncBarrierStateFromStorage,
    syncOfflineAuthState,
  ]);

  useEffect(() => {
    if (!isBrowser) {
      return;
    }

    const hideWorkContext = () => {
      invalidateBootstrapRevalidation();
      resetPrefetchCache();
      clearActiveOfflineVaultSession();
    };

    const handleGenerationChange = (event: StorageEvent) => {
      if (!authLifecycle.isBrowserSessionTransition(event)) {
        return;
      }
      hideWorkContext();
      if (event.newValue?.startsWith("pending:")) {
        setIsMembershipChanging(true);
      } else if (!authStorage.hasLogoutBarrier() && isOnline()) {
        retryBootstrap();
      }
    };

    const handleDisconnect = () => {
      hideWorkContext();
      setIsLoading(false);
    };

    const handleReconnect = () => {
      hideWorkContext();
      if (!authStorage.hasLogoutBarrier()) {
        retryBootstrap();
      }
    };

    window.addEventListener("storage", handleGenerationChange);
    window.addEventListener("offline", handleDisconnect);
    window.addEventListener("online", handleReconnect);
    return () => {
      window.removeEventListener("storage", handleGenerationChange);
      window.removeEventListener("offline", handleDisconnect);
      window.removeEventListener("online", handleReconnect);
    };
  }, [invalidateBootstrapRevalidation, isBrowser, retryBootstrap]);

  useEffect(() => {
    if (
      !isBrowser ||
      !isOnline() ||
      !browserGeneration?.startsWith("pending:")
    ) {
      return;
    }

    // The lock lets a newly opened tab distinguish an active transition from
    // a marker that survived a closed tab.
    void recoverBrowserSession(browserGeneration)
      .then(() => retryBootstrap())
      .catch(() => reportBrowserCleanupFailure(browserGeneration));
  }, [
    browserGeneration,
    isBrowser,
    recoverBrowserSession,
    reportBrowserCleanupFailure,
    retryBootstrap,
  ]);

  /**
   * Check if user has a specific permission.
   * Supports wildcard matching (e.g., "employees.*" matches "employees.read").
   */
  const hasPermission = useCallback(
    (permission: string): boolean => {
      return hasUserPermission(user, permission);
    },
    [user]
  );

  /**
   * Check if user has any organizational scopes
   * (required for Organization and Customer management)
   */

  useEffect(() => {
    if (!user) {
      return;
    }

    const owner = authLifecycle.current();
    void loadAnalyticsModule()
      .then(({ analytics }) => {
        if (authLifecycle.owns(owner)) {
          analytics?.resumeAuthenticatedSession(String(user.id));
        }
      })
      .catch((error: unknown) => {
        console.warn(
          "Failed to resume analytics for authenticated session:",
          error
        );
      });
  }, [user]);

  // Bootstrap: revalidate any stored session on app load/refresh when online.
  // Uses getCurrentUser() to confirm the session and clear it if invalid.
  useEffect(() => {
    let isActive = true;
    let didTimeout = false;
    let timeoutId: ReturnType<typeof globalThis.setTimeout> | null = null;
    const bootstrapOwner = authLifecycle.begin("restore");
    const generation = isBrowser
      ? authLifecycle.browserSessionGeneration()
      : null;
    const ownsBootstrap = () =>
      authLifecycle.owns(bootstrapOwner) &&
      (!isBrowser ||
        (!generation?.startsWith("pending:") &&
          authLifecycle.browserSessionGeneration() === generation));

    const startBootstrapRevalidation = (
      clearSensitiveStateOnInvalidSession: boolean,
      restoredUser: User | null = null
    ) => {
      const clearBootstrapToLoggedOutState = () => {
        if (shouldResetPrefetchCacheAfterStorageMismatchRef.current) {
          shouldResetPrefetchCacheAfterStorageMismatchRef.current = false;
          resetPrefetchCache();
        }
        hasLogoutBarrierRef.current = false;
        setBootstrapRecoveryReason(null);
        setUser(null);
        setIsVaultLocked(false);
        setIsLoading(false);
        syncOfflineAuthState(false);
      };

      const retryBootstrapAutomatically = () => {
        invalidateBootstrapRevalidation();
        hasAutomaticallyRetriedBootstrapRef.current = true;
        setBootstrapRecoveryReason(null);
        setIsLoading(true);
        setBootstrapRetryKey((currentValue) => currentValue + 1);
      };

      timeoutId = globalThis.setTimeout(() => {
        if (!isActive || !ownsBootstrap() || hasLogoutBarrierRef.current) {
          return;
        }

        didTimeout = true;
        authLifecycle.cancel(bootstrapOwner);
        if (
          shouldTreatBootstrapFailureWithoutStoredUserAsLoggedOut(
            clearSensitiveStateOnInvalidSession,
            authTransport.kind
          )
        ) {
          invalidateBootstrapRevalidation();
          clearBootstrapToLoggedOutState();
          return;
        }

        if (!hasAutomaticallyRetriedBootstrapRef.current) {
          retryBootstrapAutomatically();
          return;
        }

        setIsLoading(false);
        setBootstrapRecoveryReason("timeout");
        console.warn(
          `Auth bootstrap revalidation exceeded ${BOOTSTRAP_REVALIDATION_TIMEOUT_MS}ms.`
        );
      }, BOOTSTRAP_REVALIDATION_TIMEOUT_MS);

      void authTransport
        .getCurrentUser()
        .then(async (currentUser) => {
          if (!isActive || !ownsBootstrap() || hasLogoutBarrierRef.current) {
            return;
          }

          if (
            authTransport.kind === "native-bridge" &&
            restoredUser !== null &&
            currentUser.id !== restoredUser.id
          ) {
            authStorage.requireUserRevalidation();
            clearActiveOfflineVaultSession();
            setUser(null);
            syncOfflineAuthState(false);
          }

          const context = isBrowser
            ? await (
                await import("../services/authApi")
              ).getMembershipContext(bootstrapOwner.signal)
            : null;
          let persistenceResult: AuthUserPersistenceResult;

          try {
            persistenceResult = await persistAuthenticatedUser(currentUser, {
              owner: bootstrapOwner,
              shouldCommit: () =>
                isActive && ownsBootstrap() && !hasLogoutBarrierRef.current,
            });
          } catch (error: unknown) {
            throw createConfirmedBootstrapSessionError(error);
          }

          if (persistenceResult.status === "superseded") {
            return;
          }

          if (timeoutId !== null) {
            globalThis.clearTimeout(timeoutId);
          }

          if (hasLogoutBarrierRef.current || syncBarrierStateFromStorage()) {
            reconcileActiveBarrierState();
            return;
          }

          if (!isActive || !ownsBootstrap() || hasLogoutBarrierRef.current) {
            return;
          }

          hasLogoutBarrierRef.current = false;
          shouldResetPrefetchCacheAfterStorageMismatchRef.current = false;
          setBootstrapRecoveryReason(null);
          setUser(currentUser);
          setMembershipContext(context);
          setMembershipGeneration(generation);
          setIsLoading(false);
          syncOfflineAuthState(true);
        })
        .catch((error: unknown) => {
          if (timeoutId !== null) {
            globalThis.clearTimeout(timeoutId);
          }

          if (!isActive || !ownsBootstrap()) {
            return;
          }

          if (isInvalidBootstrapSessionError(error)) {
            if (!clearSensitiveStateOnInvalidSession) {
              clearBootstrapToLoggedOutState();
              return;
            }

            clearAuthenticatedState(clearSensitiveStateOnInvalidSession, {
              redirectOpenClients: false,
            });
            return;
          }

          if (isOfflineBootstrapError(error)) {
            setIsLoading(false);
            setBootstrapRecoveryReason(
              authTransport.kind === "native-bridge" &&
                !clearSensitiveStateOnInvalidSession
                ? "network"
                : null
            );
            return;
          }

          if (
            !isConfirmedBootstrapSessionError(error) &&
            shouldTreatBootstrapFailureWithoutStoredUserAsLoggedOut(
              clearSensitiveStateOnInvalidSession,
              authTransport.kind
            )
          ) {
            clearBootstrapToLoggedOutState();
            return;
          }

          if (!isRetriableBootstrapError(error)) {
            console.warn(
              "Auth bootstrap revalidation failed with a non-retriable response; holding protected routes behind recovery UI.",
              error
            );
            setIsLoading(false);
            setBootstrapRecoveryReason("network");
            return;
          }

          if (!hasAutomaticallyRetriedBootstrapRef.current) {
            retryBootstrapAutomatically();
            return;
          }

          console.warn(
            "Auth bootstrap revalidation failed; holding protected routes behind recovery UI.",
            error
          );
          setIsLoading(false);
          setBootstrapRecoveryReason(didTimeout ? "timeout" : "network");
        });
    };

    const restoreAndRevalidate = async () => {
      if (syncBarrierStateFromStorage()) {
        reconcileActiveBarrierState();
        return;
      }
      if (authStorage.hasVaultLock?.()) {
        enterLockedVaultState();
        return;
      }

      const hadStoredUser = authStorage.hasStoredUser();
      const storedUserResult =
        authTransport.kind === "native-bridge" && hadStoredUser
          ? await readStoredUserWithinBootstrapTimeout(bootstrapOwner)
          : {
              status: "completed" as const,
              user: await authStorage.getUser({ owner: bootstrapOwner }),
            };

      if (!isActive || !ownsBootstrap()) {
        return;
      }

      if (hasLogoutBarrierRef.current || syncBarrierStateFromStorage()) {
        reconcileActiveBarrierState();
        return;
      }

      if (storedUserResult.status === "timed-out") {
        setUser(null);
        setIsVaultLocked(false);
        setIsLoading(false);
        setBootstrapRecoveryReason("timeout");
        syncOfflineAuthState(false);
        return;
      }

      const storedUser = storedUserResult.user;

      if (!storedUser) {
        const shouldBootstrapWithoutStoredUser =
          shouldBootstrapSessionWithoutStoredUser(
            authTransport.kind,
            hasLogoutBarrierRef.current
          );

        if (authTransport.kind === "browser-session" && hadStoredUser) {
          if (!isOnline()) {
            setBootstrapRecoveryReason(null);
            setUser(null);
            setIsLoading(false);
            syncOfflineAuthState(false);
            return;
          }

          startBootstrapRevalidation(true);
          return;
        }

        if (shouldBootstrapWithoutStoredUser) {
          startBootstrapRevalidation(false);
          return;
        }

        setBootstrapRecoveryReason(null);
        setUser(null);
        setIsLoading(false);
        syncOfflineAuthState(false);
        return;
      }

      hasLogoutBarrierRef.current = false;
      setBootstrapRecoveryReason(null);
      setUser(isBrowser ? null : storedUser);
      setIsVaultLocked(false);

      if (authTransport.kind === "browser-session") {
        if (!isOnline()) {
          setIsLoading(false);
          syncOfflineAuthState(false);
          return;
        }

        startBootstrapRevalidation(true);
        return;
      }

      syncOfflineAuthState(true);

      const networkAvailable = await isNetworkAvailableWithinBootstrapTimeout(
        () => authTransport.isNetworkAvailable()
      );

      if (!isActive || !ownsBootstrap() || hasLogoutBarrierRef.current) {
        return;
      }

      if (!networkAvailable) {
        setIsLoading(false);
        return;
      }

      startBootstrapRevalidation(true, storedUser);
    };

    void restoreAndRevalidate().catch((error: unknown) => {
      if (!isActive || !ownsBootstrap()) {
        return;
      }

      if (isRecoverableLazyModuleError(error)) {
        console.warn(
          "Failed to restore persisted auth state because a lazy auth chunk could not be loaded; keeping the route behind recovery UI.",
          error
        );
        setUser(null);
        setIsVaultLocked(false);
        setIsLoading(false);
        setBootstrapRecoveryReason("network");
        return;
      }

      console.error("Failed to restore persisted auth state:", error);
      clearAuthenticatedState(false);
    });

    return () => {
      isActive = false;
      authLifecycle.cancel(bootstrapOwner);
      if (timeoutId !== null) {
        globalThis.clearTimeout(timeoutId);
      }
    };
  }, [
    authTransport,
    bootstrapRetryKey,
    isBrowser,
    clearAuthenticatedState,
    enterLockedVaultState,
    invalidateBootstrapRevalidation,
    persistAuthenticatedUser,
    reconcileActiveBarrierState,
    syncBarrierStateFromStorage,
    syncOfflineAuthState,
  ]);

  useEffect(() => {
    const restoreCrossTabAuthState = () => {
      if (isBrowser) {
        if (isOnline()) {
          retryBootstrap();
        }
        return;
      }
      // Stop any startup restore/revalidation that may have observed this
      // storage write before the cross-tab storage handler adopts it.
      const restoreOwner = authLifecycle.begin("restore");

      void (async () => {
        try {
          const nextUser = await authStorage.getUser({ owner: restoreOwner });

          if (!authLifecycle.owns(restoreOwner)) {
            return;
          }

          // Re-check the in-memory barrier after the async decrypt because
          // an inflight setUser() from bootstrap may have already cleared the
          // localStorage barrier (via clearLogoutBarrier()) before we got
          // here.
          if (hasLogoutBarrierRef.current || syncBarrierStateFromStorage()) {
            reconcileActiveBarrierState();
            return;
          }

          if (authStorage.getUserRevalidationOwnerToken() !== null) {
            return;
          }

          if (!nextUser) {
            revalidateSessionAfterStorageMismatch();
            return;
          }

          hasLogoutBarrierRef.current = false;
          setBootstrapRecoveryReason(null);
          setUser(nextUser);
          setIsVaultLocked(false);
          setIsLoading(false);
          syncOfflineAuthState(true);
        } catch (error) {
          if (!authLifecycle.owns(restoreOwner)) {
            return;
          }

          console.error("Failed to parse cross-tab auth state:", error);
          revalidateSessionAfterStorageMismatch();
        }
      })();
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.storageArea !== localStorage) {
        return;
      }
      if (
        (event.key === AUTH_LOGOUT_BARRIER_KEY ||
          event.key === AUTH_VAULT_STORAGE_KEY) &&
        event.newValue !== localStorage.getItem(event.key)
      ) {
        return;
      }
      if (event.key === AUTH_VAULT_STORAGE_KEY) {
        const publication = readVaultPublication(event.newValue);
        if (publication?.initialization === "pending") {
          // The writer still owns the lifecycle lock. Wait for the committed
          // profile, and stop displaying any previous account immediately.
          const previous = readVaultPublication(event.oldValue);
          if (
            typeof publication.subjectHash !== "string" ||
            previous?.subjectHash !== publication.subjectHash
          ) {
            invalidateBootstrapRevalidation();
            clearActiveOfflineVaultSession();
            resetPrefetchCache();
            setBootstrapRecoveryReason(null);
            setUser(null);
            setIsVaultLocked(false);
            setIsLoading(true);
          }
          return;
        }
      }

      const barrierChanged = authLifecycle.isBarrierStorageEvent(event);
      if (
        barrierChanged ||
        event.key === AUTH_USER_REVALIDATION_REQUIRED_KEY ||
        event.key === AUTH_VAULT_LOCK_KEY ||
        event.key === "auth_user" ||
        event.key === AUTH_VAULT_STORAGE_KEY
      ) {
        invalidateBootstrapRevalidation();
      }

      if (barrierChanged) {
        if (authStorage.hasLogoutBarrier()) {
          // The publishing tab owns the logout. Observers must not replace
          // its barrier or start a competing destructive cleanup.
          reconcileActiveBarrierState();
          return;
        }

        hasLogoutBarrierRef.current = false;
        if (authStorage.hasStoredUser()) {
          restoreCrossTabAuthState();
        }
        return;
      }

      if (event.key === AUTH_USER_REVALIDATION_REQUIRED_KEY) {
        if (event.newValue === null) {
          restoreCrossTabAuthState();
          return;
        }

        if (hasLogoutBarrierRef.current || syncBarrierStateFromStorage()) {
          reconcileActiveBarrierState();
          return;
        }

        invalidateBootstrapRevalidation();
        clearActiveOfflineVaultSession();
        setUser(null);
        setIsVaultLocked(false);
        setIsLoading(false);
        setBootstrapRecoveryReason("network");
        syncOfflineAuthState(false);
        return;
      }

      if (event.key === AUTH_VAULT_LOCK_KEY) {
        if (event.newValue !== null) {
          invalidateBootstrapRevalidation();
          enterLockedVaultState();
          return;
        }

        const unlockOwner = authLifecycle.begin("unlock");

        void (async () => {
          try {
            const result = await authStorage.unlockVault(unlockOwner);

            if (!authLifecycle.owns(unlockOwner)) {
              return;
            }

            applyVaultUnlockResult(result);
          } catch (error) {
            if (!authLifecycle.owns(unlockOwner)) {
              return;
            }

            console.error("Failed to unlock cross-tab auth vault:", error);
            preserveLockedVault();
          }
        })();
      }

      if (event.key !== "auth_user" && event.key !== AUTH_VAULT_STORAGE_KEY) {
        return;
      }

      if (
        event.newValue === null &&
        localStorage.getItem("auth_user") === null &&
        localStorage.getItem(AUTH_VAULT_STORAGE_KEY) === null
      ) {
        revalidateSessionAfterStorageMismatch();
        return;
      }

      if (
        event.key === AUTH_VAULT_STORAGE_KEY &&
        event.newValue !== null &&
        authStorage.hasVaultLock?.()
      ) {
        const owner = authLifecycle.begin("lock");
        void loadOfflineVaultModule().then(
          ({ rememberCurrentAuthVaultKeyMaterial }) => {
            if (authLifecycle.owns(owner) && authStorage.hasVaultLock()) {
              rememberCurrentAuthVaultKeyMaterial();
            }
          }
        );
        enterLockedVaultState();
        return;
      }

      restoreCrossTabAuthState();
    };

    window.addEventListener("storage", handleStorage);

    return () => {
      window.removeEventListener("storage", handleStorage);
    };
  }, [
    applyVaultUnlockResult,
    enterLockedVaultState,
    invalidateBootstrapRevalidation,
    isBrowser,
    retryBootstrap,
    preserveLockedVault,
    revalidateSessionAfterStorageMismatch,
    reconcileActiveBarrierState,
    syncBarrierStateFromStorage,
    syncOfflineAuthState,
  ]);

  useEffect(() => {
    const reconcileRestoredPageState = (event: PageTransitionEvent) => {
      if (!event.persisted) {
        return;
      }

      if (isBrowser) {
        retryBootstrap();
        return;
      }

      const restoreOwner = authLifecycle.begin("restore");

      void (async () => {
        if (syncBarrierStateFromStorage()) {
          reconcileActiveBarrierState();
          return;
        }
        if (authStorage.hasVaultLock?.()) {
          enterLockedVaultState();
          return;
        }

        const storedUser = await authStorage.getUser({ owner: restoreOwner });

        if (!authLifecycle.owns(restoreOwner)) {
          return;
        }

        // Re-check the in-memory barrier after the async decrypt.
        if (hasLogoutBarrierRef.current || syncBarrierStateFromStorage()) {
          reconcileActiveBarrierState();
          return;
        }

        if (!storedUser) {
          if (
            authTransport.kind === "native-bridge" &&
            !hasLogoutBarrierRef.current
          ) {
            hasAutomaticallyRetriedBootstrapRef.current = false;
            invalidateBootstrapRevalidation();
            setBootstrapRecoveryReason(null);
            setIsLoading(true);
            setBootstrapRetryKey((currentValue) => currentValue + 1);
            return;
          }

          if (user) {
            clearAuthenticatedState(false);
          }

          return;
        }

        hasLogoutBarrierRef.current = false;
        setBootstrapRecoveryReason(null);
        invalidateBootstrapRevalidation();
        setUser(storedUser);
        setIsVaultLocked(false);
        setIsLoading(false);
        syncOfflineAuthState(true);
      })();
    };

    window.addEventListener("pageshow", reconcileRestoredPageState);

    return () => {
      window.removeEventListener("pageshow", reconcileRestoredPageState);
    };
  }, [
    authTransport.kind,
    isBrowser,
    retryBootstrap,
    clearAuthenticatedState,
    enterLockedVaultState,
    invalidateBootstrapRevalidation,
    reconcileActiveBarrierState,
    syncBarrierStateFromStorage,
    syncOfflineAuthState,
    user,
  ]);

  // Subscribe to session:expired events.
  // This handles 401 responses from API calls when online.
  useEffect(() => {
    const unsubscribe = sessionEvents.on("session:expired", () => {
      // user and authStorage are kept in sync via login/logout/bootstrap flows.
      if (user) {
        clearAuthenticatedState(true);
      }
    });

    return unsubscribe;
  }, [clearAuthenticatedState, user]);

  const browserMembershipContext =
    isBrowser &&
    membershipGeneration === browserGeneration &&
    !browserGeneration?.startsWith("pending:") &&
    isOnline()
      ? membershipContext
      : null;
  const nativeMembership = useNativeMembershipContext(
    authTransport.membership,
    !isBrowser &&
      user?.emailVerified &&
      !isLoading &&
      !isVaultLocked &&
      !isPrivacyShielded
      ? user
      : null
  );
  const currentMembershipContext = isBrowser
    ? browserMembershipContext
    : nativeMembership.context;
  const currentMembershipGeneration = isBrowser
    ? membershipGeneration
    : nativeMembership.generation;
  const changingMembership = isBrowser
    ? isMembershipChanging
    : nativeMembership.isChanging;
  const chooseMembership = isBrowser
    ? selectMembership
    : nativeMembership.select;
  const selectedMembershipId = getSelectedActiveMembership(
    currentMembershipContext
  )?.membership_id;
  const authorization = useBoundUiAuthorization(
    user?.emailVerified && !isLoading && !changingMembership && !isVaultLocked
      ? (selectedMembershipId ?? null)
      : null,
    isBrowser ? browserGeneration : currentMembershipGeneration,
    "membership",
    getMembershipUiAuthorization
  );

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: !!user,
      isLoading,
      isPrivacyShielded,
      sensitiveUiState: getSensitiveUiState({
        isPrivacyShieldVisible: isPrivacyShielded,
        isVaultLocked,
      }),
      bootstrapRecoveryReason,
      membershipContext: currentMembershipContext,
      uiAuthorization: authorization,
      membershipGeneration: currentMembershipGeneration,
      isMembershipChanging: changingMembership,
      selectMembership: chooseMembership,
      setMembershipPreference: isBrowser ? setMembershipPreference : undefined,
      login,
      logout,
      lock,
      unlock,
      showPrivacyShield,
      hidePrivacyShield,
      retryBootstrap,
      hasPermission,
      isVaultLocked,
    }),
    [
      user,
      isLoading,
      isPrivacyShielded,
      bootstrapRecoveryReason,
      isBrowser,
      currentMembershipContext,
      authorization,
      currentMembershipGeneration,
      changingMembership,
      chooseMembership,
      setMembershipPreference,
      login,
      logout,
      lock,
      unlock,
      showPrivacyShield,
      hidePrivacyShield,
      retryBootstrap,
      hasPermission,
      isVaultLocked,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
