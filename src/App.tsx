// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router";
import { NativeRuntimePwaGuard } from "./components/NativeRuntimePwaGuard";
import { UpdatePrompt } from "./components/UpdatePrompt";
import { AuthProvider } from "./contexts/AuthContext";
import { useAuth } from "./hooks/useAuth";
import { useRecoverableLazyComponent } from "./hooks/useRecoverableLazyComponent";
import { isRouteAuthBootstrapPending } from "./components/routeGuardAuth";
import {
  LoginRouteLoadingState,
  LoginRouteVaultLockedState,
} from "./components/LoginRouteState";
import { PublicRouteLoader } from "./components/PublicRouteLoader";
import { RouteBootstrapRecoveryState } from "./components/RouteGuardState";
import { RuntimeDiscoveryFlow } from "./components/RuntimeDiscoveryFlow";
import { loadAuthenticatedAppModule } from "./lib/lazyAppModules";
import { isRecoverableLazyModuleError } from "./lib/lazyModuleErrors";
import {
  identityLinkRoutes,
  isIdentityLinkRoute,
  isIdentityPublicRoute,
  readIdentityLink,
  type IdentityLink,
  type IdentityLinkKind,
} from "./lib/identityLink";
import {
  hasNativeRuntimeBootstrapBridge,
  SecPalRuntimeBootstrap,
  type SecPalRuntimeInfo,
} from "./native";
import { Login, type LoginRuntimeBootstrapSummary } from "./pages/Login";
import {
  ForgotPasswordPage,
  IdentityLinkBrowserRequiredPage,
  IdentityOperationPage,
} from "./pages/Identity/IdentityOperationPage";
import { SourcePage } from "./pages/SourcePage";
import { getAuthTransport } from "./services/authTransport";
import {
  clearRuntimeApiBaseUrlOverride,
  getApiBaseUrl,
  setRuntimeApiBaseUrlOverride,
} from "./config";
import {
  isAndroidMockSurface,
  isAndroidSurface,
  isWebSurface,
} from "./platform/appSurface";
import type { BootstrapConfiguration } from "@/types/api";

const LOGIN_ROUTE_BOOTSTRAP_INTERACTIVE_DELAY_MS = 1000;

interface NativeRuntimeBootstrapContextValue {
  readonly loginRuntimeBootstrap: LoginRuntimeBootstrapSummary | null;
  readonly returnToRuntimeDiscovery?: () => Promise<void>;
}

const NativeRuntimeBootstrapContext =
  createContext<NativeRuntimeBootstrapContextValue>({
    loginRuntimeBootstrap: null,
    returnToRuntimeDiscovery: undefined,
  });

function useNativeRuntimeBootstrapContext() {
  return useContext(NativeRuntimeBootstrapContext);
}

function AuthenticatedAppSlot({
  onSignInAgain,
}: {
  onSignInAgain: () => void;
}) {
  const { Component, error, isLoading, retry } = useRecoverableLazyComponent(
    loadAuthenticatedAppModule
  );

  if (error) {
    if (isRecoverableLazyModuleError(error)) {
      return (
        <>
          <UpdatePrompt />
          <RouteBootstrapRecoveryState
            onRetry={retry}
            onSignInAgain={onSignInAgain}
            reason="network"
          />
        </>
      );
    }

    throw error;
  }

  if (isLoading || !Component) {
    return (
      <>
        <UpdatePrompt />
        <PublicRouteLoader />
      </>
    );
  }

  return <Component />;
}

function LoginRoute({ invitationAction }: { invitationAction?: ReactNode }) {
  const auth = useAuth();
  const { loginRuntimeBootstrap, returnToRuntimeDiscovery } =
    useNativeRuntimeBootstrapContext();
  const {
    bootstrapRecoveryReason,
    isAuthenticated,
    isVaultLocked = false,
    logout,
    retryBootstrap,
    unlock,
  } = auth;
  const handleSwitchRuntimeBootstrap = useCallback(async () => {
    if (!returnToRuntimeDiscovery) {
      return;
    }

    await logout();
    await returnToRuntimeDiscovery();
  }, [logout, returnToRuntimeDiscovery]);

  if (isVaultLocked) {
    if (!unlock) {
      return <Navigate to="/" replace />;
    }

    return (
      <LoginRouteVaultLockedState onUnlock={unlock} onSignInAgain={logout} />
    );
  }

  if (bootstrapRecoveryReason) {
    return (
      <RouteBootstrapRecoveryState
        onRetry={retryBootstrap}
        onSignInAgain={logout}
        reason={bootstrapRecoveryReason}
      />
    );
  }

  if (isRouteAuthBootstrapPending(auth)) {
    if (invitationAction) return <LoginRouteLoadingState />;
    return <LoginRouteBootstrapGate />;
  }

  if (isAuthenticated) {
    if (invitationAction) return <LoginRouteLoadingState />;
    return <Navigate to="/" replace />;
  }

  return (
    <Login
      invitationAction={invitationAction}
      runtimeBootstrap={loginRuntimeBootstrap}
      onSwitchRuntimeBootstrap={
        returnToRuntimeDiscovery ? handleSwitchRuntimeBootstrap : undefined
      }
    />
  );
}

const IdentityProofContext = createContext<{
  proof: IdentityLink | null;
  revision: number;
  discardProof: () => void;
}>({ proof: null, revision: 0, discardProof: () => undefined });

function allowsIdentityProofs() {
  // Mailbox links belong to the issuing web application and carry no instance binding.
  return isWebSurface && !hasNativeRuntimeBootstrapBridge();
}

function IdentityProofEntry({
  pathname,
  hash,
  children,
}: {
  pathname: string;
  hash: string;
  children: ReactNode;
}) {
  const location = useLocation();
  const [attempt, setAttempt] = useState(() => ({
    proof: allowsIdentityProofs() ? readIdentityLink(hash) : null,
    revision: 0,
  }));

  useLayoutEffect(() => {
    // Keep the router's current history entry identity while removing secrets.
    function scrubUrl() {
      window.history.replaceState(window.history.state, "", pathname);
    }
    if (window.location.search || window.location.hash) scrubUrl();

    // Following another link to this same document can reuse the router key.
    function handleHistoryChange(event: Event) {
      if (
        normalizePathname(window.location.pathname).toLowerCase() !== pathname
      ) {
        return;
      }
      const hash = window.location.hash;
      if (!hash && event.type === "hashchange") return;
      const proof = allowsIdentityProofs() ? readIdentityLink(hash) : null;
      if (hash || window.location.search) scrubUrl();
      setAttempt(({ revision }) => ({ proof, revision: revision + 1 }));
    }
    function discardCachedAttempt(event: PageTransitionEvent) {
      if (!event.persisted) return;
      flushSync(() => {
        setAttempt(({ revision }) => ({ proof: null, revision: revision + 1 }));
      });
    }
    window.addEventListener("popstate", handleHistoryChange);
    window.addEventListener("hashchange", handleHistoryChange);
    window.addEventListener("pagehide", discardCachedAttempt);
    window.addEventListener("pageshow", discardCachedAttempt);
    return () => {
      window.removeEventListener("popstate", handleHistoryChange);
      window.removeEventListener("hashchange", handleHistoryChange);
      window.removeEventListener("pagehide", discardCachedAttempt);
      window.removeEventListener("pageshow", discardCachedAttempt);
    };
  }, [pathname]);

  return (
    <IdentityProofContext.Provider
      value={{
        proof: attempt.proof,
        revision: attempt.revision,
        discardProof: () =>
          setAttempt((current) => ({ ...current, proof: null })),
      }}
    >
      {/* Legal navigation can save a return path even before native setup. */}
      <Routes
        location={{ ...location, pathname, search: "", hash: "", state: null }}
      >
        <Route path="*" element={children} />
      </Routes>
    </IdentityProofContext.Provider>
  );
}

function IdentityProofBoundary({ children }: { children: ReactNode }) {
  const location = useLocation();
  const pathname = normalizePathname(location.pathname).toLowerCase();
  if (!isIdentityLinkRoute(pathname)) {
    return children;
  }
  return (
    <IdentityProofEntry
      key={location.key}
      pathname={pathname}
      hash={location.hash}
    >
      {children}
    </IdentityProofEntry>
  );
}

function IdentityFlowRoute({ kind }: { kind: IdentityLinkKind }) {
  const { proof, revision, discardProof } = useContext(IdentityProofContext);
  if (isAndroidSurface || !allowsIdentityProofs()) {
    return <IdentityLinkBrowserRequiredPage />;
  }
  return (
    <IdentityOperationPage
      key={revision}
      kind={kind}
      proof={proof}
      discardProof={discardProof}
      renderSignIn={(invitationAction) => (
        <LoginRoute invitationAction={invitationAction} />
      )}
    />
  );
}

function LoginRouteBootstrapGate() {
  const [showInteractiveLogin, setShowInteractiveLogin] = useState(false);
  const isNativeBootstrap = getAuthTransport().kind === "native-bridge";
  const { logout } = useAuth();
  const { loginRuntimeBootstrap, returnToRuntimeDiscovery } =
    useNativeRuntimeBootstrapContext();
  const handleSwitchRuntimeBootstrap = useCallback(async () => {
    if (!returnToRuntimeDiscovery) {
      return;
    }

    await logout();
    await returnToRuntimeDiscovery();
  }, [logout, returnToRuntimeDiscovery]);

  useEffect(() => {
    if (isNativeBootstrap) {
      return;
    }

    const timeoutId = globalThis.setTimeout(() => {
      setShowInteractiveLogin(true);
    }, LOGIN_ROUTE_BOOTSTRAP_INTERACTIVE_DELAY_MS);

    return () => {
      globalThis.clearTimeout(timeoutId);
    };
  }, [isNativeBootstrap]);

  return showInteractiveLogin ? (
    <Login
      runtimeBootstrap={loginRuntimeBootstrap}
      onSwitchRuntimeBootstrap={
        returnToRuntimeDiscovery ? handleSwitchRuntimeBootstrap : undefined
      }
    />
  ) : (
    <LoginRouteLoadingState />
  );
}

function AuthenticatedAppRoute() {
  const auth = useAuth();
  const {
    bootstrapRecoveryReason,
    isAuthenticated,
    isVaultLocked = false,
    logout,
    retryBootstrap,
    unlock,
  } = auth;

  if (isRouteAuthBootstrapPending(auth)) {
    return (
      <>
        <UpdatePrompt />
        <PublicRouteLoader />
      </>
    );
  }

  if (isVaultLocked) {
    if (!unlock) {
      return <Navigate to="/login" replace />;
    }

    return (
      <>
        <UpdatePrompt />
        <LoginRouteVaultLockedState onUnlock={unlock} onSignInAgain={logout} />
      </>
    );
  }

  if (bootstrapRecoveryReason) {
    return (
      <>
        <UpdatePrompt />
        <RouteBootstrapRecoveryState
          onRetry={retryBootstrap}
          onSignInAgain={logout}
          reason={bootstrapRecoveryReason}
        />
      </>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <AuthenticatedAppSlot onSignInAgain={logout} />;
}

function PublicRouteUpdatePrompt() {
  const { pathname } = useLocation();
  const normalizedPathname =
    pathname !== "/" && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;
  const isPublicRoute =
    normalizedPathname === "/login" ||
    normalizedPathname === "/source" ||
    isIdentityPublicRoute(normalizedPathname);

  if (!isPublicRoute) {
    return null;
  }

  return <UpdatePrompt />;
}

function normalizePathname(pathname: string): string {
  return pathname !== "/" && pathname.endsWith("/")
    ? pathname.slice(0, -1)
    : pathname;
}

function toLoginRuntimeBootstrapSummary(
  bootstrap: {
    apiOrigin: string;
    instanceDisplayName: string;
    features?: {
      passwordLoginEnabled: boolean;
      passkeyLoginEnabled: boolean;
    };
  } | null
): LoginRuntimeBootstrapSummary | null {
  if (!bootstrap) {
    return null;
  }

  return {
    apiOrigin: bootstrap.apiOrigin,
    instanceDisplayName: bootstrap.instanceDisplayName,
    features: bootstrap.features,
  };
}

function toLoginRuntimeBootstrapSummaryFromConfiguration(
  bootstrap: BootstrapConfiguration
): LoginRuntimeBootstrapSummary {
  return {
    apiOrigin: new URL(bootstrap.api_base_url).origin,
    instanceDisplayName: bootstrap.instance.display_name,
    features: {
      passwordLoginEnabled: bootstrap.features.password_login,
      passkeyLoginEnabled: bootstrap.features.passkey_login,
    },
  };
}

function getAndroidMockRuntimeBootstrap(): LoginRuntimeBootstrapSummary | null {
  if (!isAndroidMockSurface) {
    return null;
  }

  try {
    const configuredApiBaseUrl = getApiBaseUrl();
    const runtimeBaseUrl =
      typeof window === "undefined" ? undefined : window.location.href;
    const apiOrigin = new URL(configuredApiBaseUrl || "/", runtimeBaseUrl)
      .origin;
    const configuredInstanceName =
      import.meta.env.VITE_ANDROID_MOCK_INSTANCE_DISPLAY_NAME?.trim();

    return {
      instanceDisplayName: configuredInstanceName || apiOrigin,
      apiOrigin,
    };
  } catch {
    return null;
  }
}

function getAndroidMockRuntimeInfo(): SecPalRuntimeInfo {
  return {
    clientPlatform: "android",
    appVersion: "999.0.0-mock",
    appBuild: 2_147_483_647,
  };
}

function NativeRuntimeDiscoveryGate({
  children,
}: {
  children: React.ReactNode;
}) {
  const { logout } = useAuth();
  const { pathname } = useLocation();
  const [runtimeInfo, setRuntimeInfo] = useState<SecPalRuntimeInfo | null>(
    null
  );
  const [loginRuntimeBootstrap, setLoginRuntimeBootstrap] =
    useState<LoginRuntimeBootstrapSummary | null>(null);
  const [isDiscoveryRequired, setIsDiscoveryRequired] = useState(false);
  const [isCheckingRuntime, setIsCheckingRuntime] = useState(true);
  const isMountedRef = useRef(true);
  const androidMockRuntimeBootstrap = useMemo(
    () => getAndroidMockRuntimeBootstrap(),
    []
  );
  const effectiveLoginRuntimeBootstrap =
    loginRuntimeBootstrap ?? androidMockRuntimeBootstrap;
  const normalizedPathname = normalizePathname(pathname);
  const bypassRuntimeDiscovery =
    normalizedPathname === "/source" ||
    (isIdentityLinkRoute(normalizedPathname) && !allowsIdentityProofs());

  const revokeCurrentRuntimeSession = useCallback(async () => {
    try {
      await getAuthTransport().logout();
    } catch (error) {
      console.warn(
        "Failed to revoke the current auth session before switching Android instances:",
        error
      );
    }
  }, []);

  const requireRuntimeDiscovery = useCallback(
    async ({
      clearAuthState = true,
      isActive = () => true,
    }: {
      clearAuthState?: boolean;
      isActive?: () => boolean;
    } = {}) => {
      const shouldContinue = () => isMountedRef.current && isActive();

      if (!shouldContinue()) {
        return;
      }

      if (androidMockRuntimeBootstrap) {
        setLoginRuntimeBootstrap(null);

        if (clearAuthState) {
          await logout();
        }

        if (!shouldContinue()) {
          return;
        }

        setRuntimeInfo(getAndroidMockRuntimeInfo());
        setIsDiscoveryRequired(true);
        return;
      }

      const nextRuntimeInfo = await SecPalRuntimeBootstrap.getRuntimeInfo();

      if (!shouldContinue()) {
        return;
      }

      setLoginRuntimeBootstrap(null);

      if (nextRuntimeInfo?.clientPlatform === "android") {
        if (clearAuthState) {
          await logout();
        }

        if (!shouldContinue()) {
          return;
        }

        setRuntimeInfo(nextRuntimeInfo);
        setIsDiscoveryRequired(true);
      } else {
        setRuntimeInfo(null);
        setIsDiscoveryRequired(false);
      }
    },
    [androidMockRuntimeBootstrap, logout]
  );

  const returnToRuntimeDiscovery = useCallback(async () => {
    await revokeCurrentRuntimeSession();

    if (androidMockRuntimeBootstrap) {
      clearRuntimeApiBaseUrlOverride();
    } else {
      await SecPalRuntimeBootstrap.clearRuntimeBootstrap();
    }

    await requireRuntimeDiscovery({ clearAuthState: false });
  }, [
    androidMockRuntimeBootstrap,
    requireRuntimeDiscovery,
    revokeCurrentRuntimeSession,
  ]);

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function checkRuntimeBootstrap() {
      if (androidMockRuntimeBootstrap) {
        setLoginRuntimeBootstrap(androidMockRuntimeBootstrap);
        setIsDiscoveryRequired(false);
        setRuntimeInfo(null);
        setIsCheckingRuntime(false);
        return;
      }

      try {
        const bootstrapState =
          await SecPalRuntimeBootstrap.getRuntimeBootstrap();

        if (!isMounted) {
          return;
        }

        if (!bootstrapState) {
          await requireRuntimeDiscovery({ isActive: () => isMounted });
          return;
        }

        if (bootstrapState.configured) {
          setLoginRuntimeBootstrap(
            toLoginRuntimeBootstrapSummary(bootstrapState.bootstrap ?? null)
          );
          setIsDiscoveryRequired(false);
          setRuntimeInfo(null);
          setIsCheckingRuntime(false);
          return;
        }

        const nextRuntimeInfo = await SecPalRuntimeBootstrap.getRuntimeInfo();

        if (!isMounted) {
          return;
        }

        if (nextRuntimeInfo?.clientPlatform === "android") {
          setLoginRuntimeBootstrap(null);
          await logout();
          if (!isMounted) {
            return;
          }
          setRuntimeInfo(nextRuntimeInfo);
          setIsDiscoveryRequired(true);
        } else {
          setLoginRuntimeBootstrap(null);
          setRuntimeInfo(null);
          setIsDiscoveryRequired(false);
        }
      } catch {
        if (isMounted) {
          await requireRuntimeDiscovery({ isActive: () => isMounted });
        }
      } finally {
        if (isMounted) {
          setIsCheckingRuntime(false);
        }
      }
    }

    void checkRuntimeBootstrap();

    return () => {
      isMounted = false;
    };
  }, [androidMockRuntimeBootstrap, logout, requireRuntimeDiscovery]);

  if (bypassRuntimeDiscovery) {
    return (
      <NativeRuntimeBootstrapContext.Provider
        value={{
          loginRuntimeBootstrap: effectiveLoginRuntimeBootstrap,
          returnToRuntimeDiscovery,
        }}
      >
        {children}
      </NativeRuntimeBootstrapContext.Provider>
    );
  }

  if (isCheckingRuntime) {
    return <PublicRouteLoader />;
  }

  if (isDiscoveryRequired && runtimeInfo) {
    return (
      <RuntimeDiscoveryFlow
        runtimeInfo={runtimeInfo}
        onConfigured={(bootstrap) => {
          if (androidMockRuntimeBootstrap) {
            setRuntimeApiBaseUrlOverride(bootstrap.api_base_url);
          }

          setLoginRuntimeBootstrap(
            toLoginRuntimeBootstrapSummaryFromConfiguration(bootstrap)
          );
          setIsDiscoveryRequired(false);
          setRuntimeInfo(null);
        }}
      />
    );
  }

  return (
    <NativeRuntimeBootstrapContext.Provider
      value={{
        loginRuntimeBootstrap: effectiveLoginRuntimeBootstrap,
        returnToRuntimeDiscovery,
      }}
    >
      {children}
    </NativeRuntimeBootstrapContext.Provider>
  );
}

function ApplicationRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginRoute />} />
      <Route
        path="/forgot-password"
        element={
          isAndroidSurface ? (
            <IdentityLinkBrowserRequiredPage />
          ) : (
            <ForgotPasswordPage />
          )
        }
      />
      {Object.entries(identityLinkRoutes).map(([pathname, kind]) => (
        <Route
          key={pathname}
          path={pathname}
          element={<IdentityFlowRoute kind={kind} />}
        />
      ))}
      <Route path="/source" element={<SourcePage />} />
      <Route path="*" element={<AuthenticatedAppRoute />} />
    </Routes>
  );
}

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <IdentityProofBoundary>
          <NativeRuntimePwaGuard />
          <PublicRouteUpdatePrompt />
          <NativeRuntimeDiscoveryGate>
            <Suspense fallback={<PublicRouteLoader />}>
              <ApplicationRoutes />
            </Suspense>
          </NativeRuntimeDiscoveryGate>
        </IdentityProofBoundary>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
