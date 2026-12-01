// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
  LoginMfaChallengeResponse,
  MembershipContext,
  MfaChallenge,
  UiResourceKind,
} from "@/types/api";
import type { User } from "../contexts/auth-context";
import {
  clearBrowserPushInstallationId,
  peekBrowserPushInstallationId,
  setBrowserPushLogoutInProgress,
} from "../lib/browserPushState";
import { authLifecycle } from "../lib/authLifecycle";
import { isTransientModuleLoadError } from "../lib/lazyModuleErrors";
import { AuthApiError } from "./AuthApiError";
import { sanitizeAuthUser } from "./authState";
import { NATIVE_AUTH_LOGOUT_EVENT_NAME } from "./nativeAuthEvents";
import { isOnline } from "./sessionEvents";

export { AuthApiError } from "./AuthApiError";

const nativeAuthBridgeLogoutEventProxies = new WeakSet<NativeAuthBridge>();
const nativeAuthBridgePatchedLogouts = new WeakSet<NativeAuthBridge>();
const nativeAuthBridgeLogoutEventProxyCache = new WeakMap<
  NativeAuthBridge,
  NativeAuthBridge
>();
const nativeAuthBridgeImmutableWarnings = new WeakSet<NativeAuthBridge>();

async function loadAuthApiModule() {
  return await import("./authApi");
}

async function loadNotificationInstallationsModule() {
  return await import("./notificationInstallationsApi");
}

function dispatchNativeAuthLogoutEvent(): void {
  if (typeof window === "undefined") {
    return;
  }

  window.dispatchEvent(new Event(NATIVE_AUTH_LOGOUT_EVENT_NAME));
}

export interface AuthCredentials {
  email: string;
  password: string;
}

export interface AuthenticatedLoginResult {
  status: "authenticated";
  user: User;
  membershipContext?: MembershipContext;
  sessionGeneration?: string;
}

export interface MfaRequiredLoginResult {
  status: "mfa_required";
  challenge: MfaChallenge;
}

export type AuthLoginResult = AuthenticatedLoginResult | MfaRequiredLoginResult;

export type AuthTransportKind = "browser-session" | "native-bridge";

export interface NativeAuthBridge {
  login(credentials: AuthCredentials): Promise<unknown>;
  loginWithPasskey?(): Promise<unknown>;
  logout(): Promise<void>;
  logoutAll?(): Promise<void>;
  getCurrentUser(): Promise<unknown>;
  getMembershipContext?(): Promise<unknown>;
  selectMembership?(membershipId: string): Promise<unknown>;
  getMembershipUiAuthorization?(): Promise<unknown>;
  getMembershipResourceUiAuthorization?(
    kind: UiResourceKind,
    resourceId: string
  ): Promise<unknown>;
  isNetworkAvailable?(): Promise<boolean>;
}

export interface NativeMembershipTransport {
  getContext(): Promise<MembershipContext>;
  select(membershipId: string): Promise<MembershipContext>;
}

export interface AuthTransport {
  readonly kind: AuthTransportKind;
  readonly membership?: NativeMembershipTransport;
  login(credentials: AuthCredentials): Promise<AuthLoginResult>;
  supportsPasskeyLogin(): boolean;
  loginWithPasskey(): Promise<AuthenticatedLoginResult>;
  logout(options?: BrowserLogoutCompletion): Promise<void>;
  logoutAll(): Promise<void>;
  getCurrentUser(): Promise<User>;
  isNetworkAvailable(): Promise<boolean>;
}

interface BrowserLogoutCompletion {
  signal: AbortSignal;
  afterRevocation: () => Promise<void> | void;
}

const BROWSER_PUSH_LOGOUT_REVOCATION_TIMEOUT_MS = 1000;
const TEMPORARY_LOGIN_UNAVAILABLE_MESSAGE =
  "Login is temporarily unavailable. Please try again later.";

async function finalizeAuthenticatedLogin(
  payload: unknown,
  loginOperation: string,
  getCurrentUserImpl: () => Promise<unknown>,
  currentUserOperation: string
): Promise<AuthenticatedLoginResult> {
  const loginUser = sanitizeAuthPayload(payload, loginOperation);

  try {
    const currentUser = await getCurrentUserImpl();

    return {
      status: "authenticated",
      user: sanitizeAuthPayload(currentUser, currentUserOperation),
    };
  } catch (err) {
    if (err instanceof Error) {
      return {
        status: "authenticated",
        user: loginUser,
      };
    }

    throw err;
  }
}

function isMfaChallengeResponse(
  payload: unknown
): payload is LoginMfaChallengeResponse {
  return (
    typeof payload === "object" &&
    payload !== null &&
    "challenge" in payload &&
    typeof (payload as { challenge?: unknown }).challenge === "object" &&
    (payload as { challenge?: unknown }).challenge !== null
  );
}

function sanitizeAuthPayload(payload: unknown, operation: string): User {
  const candidate =
    typeof payload === "object" && payload !== null && "user" in payload
      ? (payload as Record<string, unknown>).user
      : payload;

  const sanitizedUser = sanitizeAuthUser(candidate);

  if (!sanitizedUser) {
    throw new AuthApiError(
      `${operation} returned an invalid or unsafe auth user payload`
    );
  }

  return sanitizedUser;
}

async function waitForPushRevocationToSettle(
  pushRevocation: Promise<void>
): Promise<void> {
  let timeoutId: ReturnType<typeof setTimeout> | null = null;

  try {
    await Promise.race([
      pushRevocation,
      new Promise<void>((resolve) => {
        timeoutId = setTimeout(
          resolve,
          BROWSER_PUSH_LOGOUT_REVOCATION_TIMEOUT_MS
        );
      }),
    ]);
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }
}

function revokeBrowserPushInstallationForLogout(): Promise<void> | null {
  const installationId = peekBrowserPushInstallationId();

  if (!installationId) {
    return null;
  }

  return loadNotificationInstallationsModule()
    .then(({ revokeBrowserNotificationInstallation }) =>
      revokeBrowserNotificationInstallation(installationId)
    )
    .then(
      () => undefined,
      (error: unknown) => {
        console.warn(
          "Failed to revoke browser push installation during logout:",
          error
        );
      }
    )
    .finally(() => {
      if (peekBrowserPushInstallationId() === installationId) {
        clearBrowserPushInstallationId();
      }
    });
}

const browserSessionAuthTransport: AuthTransport = {
  kind: "browser-session",
  async login(credentials): Promise<AuthLoginResult> {
    let browserApi: typeof import("./authApi");

    try {
      browserApi = await loadAuthApiModule();
    } catch (error) {
      if (isTransientModuleLoadError(error)) {
        throw new AuthApiError(
          TEMPORARY_LOGIN_UNAVAILABLE_MESSAGE,
          undefined,
          503,
          "AUTH_CHUNK_LOAD_FAILED"
        );
      }

      throw error;
    }

    const { value: result, generation } =
      await authLifecycle.changeBrowserSession((signal) =>
        browserApi.login(credentials, signal)
      );

    if (isMfaChallengeResponse(result)) {
      return {
        status: "mfa_required",
        challenge: result.challenge,
      };
    }

    return {
      status: "authenticated",
      user: browserApi.readBrowserIdentity(result.user),
      sessionGeneration: generation,
      membershipContext: browserApi.readSignInMembershipContext(
        result.membership_context
      ),
    };
  },
  supportsPasskeyLogin(): boolean {
    return false;
  },
  async loginWithPasskey(): Promise<AuthenticatedLoginResult> {
    throw new AuthApiError(
      "Browser-session transport does not support transport-managed passkey sign-in"
    );
  },
  async logout(completion?: BrowserLogoutCompletion): Promise<void> {
    if (completion?.signal.aborted) return;
    const expectedGeneration = completion
      ? authLifecycle.browserSessionGeneration()
      : undefined;
    const expectedOwner = completion ? authLifecycle.current() : undefined;
    setBrowserPushLogoutInProgress(true);
    const pushRevocation = revokeBrowserPushInstallationForLogout();

    try {
      if (pushRevocation) {
        await waitForPushRevocationToSettle(pushRevocation);
      }
    } finally {
      try {
        const { logout: logoutBrowserSession } = await loadAuthApiModule();
        if (!completion) {
          await authLifecycle.changeBrowserSession(logoutBrowserSession, {
            transition: "revocation",
          });
        } else if (!completion.signal.aborted) {
          const { value } = await authLifecycle.changeBrowserSession(
            async (signal) => {
              if (completion.signal.aborted) return {};
              const owner = authLifecycle.current();
              const pending = authLifecycle.browserSessionGeneration();
              try {
                await logoutBrowserSession(signal);
              } catch (error) {
                if (!(error instanceof AuthApiError) || error.status !== 401) {
                  throw error;
                }
              }
              if (
                completion.signal.aborted ||
                signal.aborted ||
                !authLifecycle.owns(owner) ||
                authLifecycle.browserSessionGeneration() !== pending
              ) {
                return {};
              }
              // Start local cleanup while this revocation still owns the session.
              return { cleanup: completion.afterRevocation() };
            },
            { transition: "revocation", expectedGeneration, expectedOwner }
          );
          await value.cleanup;
        }
      } finally {
        setBrowserPushLogoutInProgress(false);
      }
    }
  },
  async logoutAll(): Promise<void> {
    setBrowserPushLogoutInProgress(true);
    const pushRevocation = revokeBrowserPushInstallationForLogout();

    try {
      if (pushRevocation) {
        await waitForPushRevocationToSettle(pushRevocation);
      }
    } finally {
      try {
        const { logoutAll: logoutAllBrowserSessions } =
          await loadAuthApiModule();
        await authLifecycle.changeBrowserSession(logoutAllBrowserSessions, {
          transition: "revocation",
        });
      } finally {
        setBrowserPushLogoutInProgress(false);
      }
    }
  },
  async getCurrentUser(): Promise<User> {
    const { getCurrentUser, readBrowserIdentity } = await loadAuthApiModule();

    return readBrowserIdentity(await getCurrentUser());
  },
  async isNetworkAvailable(): Promise<boolean> {
    return isOnline();
  },
};

function createNativeBridgeAuthTransport(
  nativeAuthBridge: NativeAuthBridge
): AuthTransport {
  const { getMembershipContext, selectMembership } = nativeAuthBridge;
  return {
    kind: "native-bridge",
    membership:
      getMembershipContext && selectMembership
        ? {
            async getContext() {
              const { readMembershipContext } = await loadAuthApiModule();
              return readMembershipContext(
                await getMembershipContext.call(nativeAuthBridge)
              );
            },
            async select(membershipId) {
              const { readMembershipContext } = await loadAuthApiModule();
              return readMembershipContext(
                await selectMembership.call(nativeAuthBridge, membershipId)
              );
            },
          }
        : undefined,
    async login(credentials): Promise<AuthLoginResult> {
      const result = await nativeAuthBridge.login(credentials);

      return finalizeAuthenticatedLogin(
        result,
        "Native auth login",
        () => nativeAuthBridge.getCurrentUser(),
        "Native auth current-user fetch"
      );
    },
    supportsPasskeyLogin(): boolean {
      return typeof nativeAuthBridge.loginWithPasskey === "function";
    },
    async loginWithPasskey(): Promise<AuthenticatedLoginResult> {
      if (typeof nativeAuthBridge.loginWithPasskey !== "function") {
        throw new AuthApiError(
          "Native auth transport does not support passkey sign-in"
        );
      }

      const result = await nativeAuthBridge.loginWithPasskey();

      return finalizeAuthenticatedLogin(
        result,
        "Native passkey login",
        () => nativeAuthBridge.getCurrentUser(),
        "Native auth current-user fetch"
      );
    },
    async logout(): Promise<void> {
      await nativeAuthBridge.logout();
      if (!bridgeDispatchesLogoutEvent(nativeAuthBridge)) {
        dispatchNativeAuthLogoutEvent();
      }
    },
    async logoutAll(): Promise<void> {
      if (typeof nativeAuthBridge.logoutAll !== "function") {
        throw new AuthApiError(
          "Native auth transport does not support logout-all"
        );
      }

      await nativeAuthBridge.logoutAll();
    },
    async getCurrentUser(): Promise<User> {
      const user = await nativeAuthBridge.getCurrentUser();

      return sanitizeAuthPayload(user, "Native auth current-user fetch");
    },
    async isNetworkAvailable(): Promise<boolean> {
      if (typeof nativeAuthBridge.isNetworkAvailable !== "function") {
        return isOnline();
      }

      try {
        return (await nativeAuthBridge.isNetworkAvailable()) === true;
      } catch {
        return isOnline();
      }
    },
  };
}

function isNativeAuthBridge(value: unknown): value is NativeAuthBridge {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const candidate = value as Record<string, unknown>;

  return (
    typeof candidate.login === "function" &&
    typeof candidate.logout === "function" &&
    typeof candidate.getCurrentUser === "function"
  );
}

function bridgeDispatchesLogoutEvent(bridge: NativeAuthBridge): boolean {
  return (
    nativeAuthBridgeLogoutEventProxies.has(bridge) ||
    nativeAuthBridgePatchedLogouts.has(bridge)
  );
}

function getLogoutPropertyDescriptor(
  nativeAuthBridge: NativeAuthBridge
): PropertyDescriptor | undefined {
  return Object.getOwnPropertyDescriptor(nativeAuthBridge, "logout");
}

function canProxyNativeAuthBridgeLogout(
  nativeAuthBridge: NativeAuthBridge
): boolean {
  const logoutDescriptor = getLogoutPropertyDescriptor(nativeAuthBridge);

  return !(
    logoutDescriptor &&
    "value" in logoutDescriptor &&
    logoutDescriptor.configurable === false &&
    logoutDescriptor.writable === false
  );
}

function canPatchNativeAuthBridgeLogout(
  nativeAuthBridge: NativeAuthBridge
): boolean {
  const logoutDescriptor = getLogoutPropertyDescriptor(nativeAuthBridge);

  if (!logoutDescriptor) {
    return Object.isExtensible(nativeAuthBridge);
  }

  if ("value" in logoutDescriptor) {
    return (
      logoutDescriptor.writable === true ||
      logoutDescriptor.configurable === true
    );
  }

  return (
    logoutDescriptor.set !== undefined || logoutDescriptor.configurable === true
  );
}

function canReplaceGlobalNativeAuthBridge(): boolean {
  const bridgeDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "SecPalNativeAuthBridge"
  );

  if (!bridgeDescriptor) {
    return true;
  }

  if ("value" in bridgeDescriptor) {
    return (
      bridgeDescriptor.writable === true ||
      bridgeDescriptor.configurable === true
    );
  }

  return (
    bridgeDescriptor.set !== undefined || bridgeDescriptor.configurable === true
  );
}

function setGlobalNativeAuthBridge(bridge: NativeAuthBridge): boolean {
  const bridgeDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "SecPalNativeAuthBridge"
  );

  if (!bridgeDescriptor || bridgeDescriptor.writable === true) {
    (
      globalThis as {
        SecPalNativeAuthBridge?: NativeAuthBridge;
      }
    ).SecPalNativeAuthBridge = bridge;
    return true;
  }

  if (bridgeDescriptor.configurable === true) {
    Object.defineProperty(globalThis, "SecPalNativeAuthBridge", {
      configurable: true,
      enumerable: bridgeDescriptor.enumerable ?? true,
      value: bridge,
      writable: true,
    });
    return true;
  }

  return false;
}

function warnImmutableNativeAuthBridge(
  nativeAuthBridge: NativeAuthBridge
): void {
  if (nativeAuthBridgeImmutableWarnings.has(nativeAuthBridge)) {
    return;
  }

  nativeAuthBridgeImmutableWarnings.add(nativeAuthBridge);
  console.warn(
    "SecPalNativeAuthBridge is immutable; direct logout calls must dispatch secpal:native-auth-logout from the native runtime."
  );
}

function patchNativeAuthBridgeLogout(nativeAuthBridge: NativeAuthBridge): void {
  if (bridgeDispatchesLogoutEvent(nativeAuthBridge)) {
    return;
  }

  const logoutDescriptor = getLogoutPropertyDescriptor(nativeAuthBridge);
  const originalLogout = nativeAuthBridge.logout;
  const logoutWithEventDispatch = async function logoutWithEventDispatch() {
    await originalLogout.call(nativeAuthBridge);
    dispatchNativeAuthLogoutEvent();
  };

  if (
    !logoutDescriptor ||
    ("value" in logoutDescriptor && logoutDescriptor.writable === true) ||
    logoutDescriptor.set !== undefined
  ) {
    nativeAuthBridge.logout = logoutWithEventDispatch;
  } else {
    Object.defineProperty(nativeAuthBridge, "logout", {
      configurable: true,
      enumerable: logoutDescriptor.enumerable ?? true,
      value: logoutWithEventDispatch,
      writable: true,
    });
  }

  nativeAuthBridgePatchedLogouts.add(nativeAuthBridge);
}

function wrapNativeAuthBridgeLogout(
  nativeAuthBridge: NativeAuthBridge
): NativeAuthBridge {
  if (bridgeDispatchesLogoutEvent(nativeAuthBridge)) {
    return nativeAuthBridge;
  }

  if (canPatchNativeAuthBridgeLogout(nativeAuthBridge)) {
    patchNativeAuthBridgeLogout(nativeAuthBridge);
    return nativeAuthBridge;
  }

  const cachedProxy =
    nativeAuthBridgeLogoutEventProxyCache.get(nativeAuthBridge);

  if (cachedProxy) {
    return cachedProxy;
  }

  if (!canProxyNativeAuthBridgeLogout(nativeAuthBridge)) {
    warnImmutableNativeAuthBridge(nativeAuthBridge);
    return nativeAuthBridge;
  }

  const proxy = new Proxy(nativeAuthBridge, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver);

      if (property === "logout") {
        return async () => {
          await target.logout.call(target);
          dispatchNativeAuthLogoutEvent();
        };
      }

      if (typeof value === "function") {
        return value.bind(target);
      }

      return value;
    },
  });

  nativeAuthBridgeLogoutEventProxies.add(proxy);
  nativeAuthBridgeLogoutEventProxyCache.set(nativeAuthBridge, proxy);

  return proxy;
}

export function getNativeAuthBridge(): NativeAuthBridge | null {
  const bridgeGlobal = globalThis as {
    SecPalNativeAuthBridge?: unknown;
  };
  const candidate = bridgeGlobal.SecPalNativeAuthBridge;

  if (!isNativeAuthBridge(candidate)) {
    return null;
  }

  const wrappedBridge = wrapNativeAuthBridgeLogout(candidate);

  if (wrappedBridge !== candidate) {
    if (
      !canReplaceGlobalNativeAuthBridge() ||
      !setGlobalNativeAuthBridge(wrappedBridge)
    ) {
      warnImmutableNativeAuthBridge(candidate);
      return candidate;
    }
  }

  return wrappedBridge;
}

export function resolveAuthTransport(options?: {
  nativeBridge?: NativeAuthBridge | null;
}): AuthTransport {
  const nativeBridge =
    options?.nativeBridge !== undefined
      ? options.nativeBridge
      : getNativeAuthBridge();

  return nativeBridge
    ? createNativeBridgeAuthTransport(nativeBridge)
    : browserSessionAuthTransport;
}

export function getAuthTransport(): AuthTransport {
  return resolveAuthTransport();
}
