// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, type Page } from "@playwright/test";
import {
  isRemotePlaywrightTarget,
  isWorkspacePreviewTarget,
  resolvePlaywrightBaseUrl,
} from "./target-urls";

export interface TestUserCredentials {
  email: string;
  password: string;
}

export interface LoginSubmitState {
  disabled: boolean;
  ariaDisabled: string | null;
  text: string | null;
  healthWarning: string | null;
  offlineWarning: string | null;
  lockoutWarning: string | null;
  error: string | null;
}

export interface AuthResolutionState {
  pathname: string;
  hasUserMenu: boolean;
  hasSidebarTrigger: boolean;
  /** Pre-contract users use `OnboardingLayout` (Sign out) instead of the main nav user menu. */
  hasOnboardingShell: boolean;
  hasBootstrapRecoveryScreen: boolean;
}

export type AuthResolution =
  "authenticated" | "login" | "recovery" | "unresolved";

const DEFAULT_LOCAL_TEST_USER: TestUserCredentials = {
  email: "test@example.com",
  password: "password",
};

const LOGIN_READY_TIMEOUT_MS = 15_000;
const AUTH_RESOLUTION_TIMEOUT_MS = 15_000;
const BOOTSTRAP_RECOVERY_SELECTOR =
  '[data-route-guard-state="bootstrap-recovery"]';
export const AUTH_SIDEBAR_TRIGGER_SELECTOR = '[data-slot="sidebar-trigger"]';

function isLocalPlaywrightHost(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "127.0.0.1" ||
    hostname.startsWith("127.") ||
    hostname === "::1" ||
    hostname === "[::1]"
  );
}

export function isRemoteE2ETarget(baseUrl?: string): boolean {
  const resolved = baseUrl ?? resolvePlaywrightBaseUrl();
  if (!isRemotePlaywrightTarget(resolved)) {
    return false;
  }
  try {
    return !isLocalPlaywrightHost(new URL(resolved).hostname);
  } catch {
    return true;
  }
}

export function buildTestUser(
  env: NodeJS.ProcessEnv = process.env,
  baseUrl?: string
): TestUserCredentials {
  const email = env.TEST_USER_EMAIL?.trim() ?? "";
  const password = env.TEST_USER_PASSWORD?.trim() ?? "";
  const resolvedBase = baseUrl ?? resolvePlaywrightBaseUrl(env);
  const liveOnboarding = env.PLAYWRIGHT_LIVE_ONBOARDING === "1";

  const preview = isWorkspacePreviewTarget(resolvedBase);
  if (
    isRemoteE2ETarget(resolvedBase) &&
    (!preview || liveOnboarding) &&
    (!email || !password)
  ) {
    const purpose = preview
      ? "for a provisioned live-onboarding test account"
      : "for a non-workspace remote target";
    throw new Error(
      `TEST_USER_EMAIL and TEST_USER_PASSWORD must be set ${purpose} (${resolvedBase}).`
    );
  }

  return {
    email: email || DEFAULT_LOCAL_TEST_USER.email,
    password: password || DEFAULT_LOCAL_TEST_USER.password,
  };
}

// Named entry point for callers that require credentials before starting Playwright.
export function getConfiguredTestUserOrThrow(
  env: NodeJS.ProcessEnv = process.env,
  baseUrl?: string
): TestUserCredentials {
  const resolvedBase = baseUrl ?? resolvePlaywrightBaseUrl(env);
  return buildTestUser(env, resolvedBase);
}

function normalizeAuthCacheKeyPart(value: string): string {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return normalized || "default";
}

export function getAuthStateCachePath(
  user: TestUserCredentials,
  baseUrl?: string
): string {
  const resolved = baseUrl ?? resolvePlaywrightBaseUrl();
  let targetScope: string;

  try {
    // Derive the scope from the URL host so different ports and hostnames
    // always produce distinct cache files.
    targetScope = new URL(resolved).host;
  } catch {
    targetScope = isRemoteE2ETarget(resolved) ? "remote" : "local";
  }

  const scopePart = normalizeAuthCacheKeyPart(targetScope);
  const userPart = normalizeAuthCacheKeyPart(user.email);

  return `./tests/e2e/.auth/${scopePart}-${userPart}.json`;
}

export function describeLoginBlockingState(
  state: LoginSubmitState
): string | null {
  if (!state.disabled) {
    return null;
  }

  if (state.healthWarning) {
    return `Login blocked by health gate: ${state.healthWarning}`;
  }

  if (state.offlineWarning) {
    return `Login blocked by offline gate: ${state.offlineWarning}`;
  }

  if (state.lockoutWarning) {
    return `Login blocked by rate-limit lockout: ${state.lockoutWarning}`;
  }

  if (state.error) {
    return `Login blocked with visible error: ${state.error}`;
  }

  if (state.text) {
    return `Login submit is still disabled (${state.text}).`;
  }

  return "Login submit is still disabled.";
}

export function describeAuthResolutionState(
  state: AuthResolutionState
): AuthResolution {
  if (
    state.hasUserMenu ||
    state.hasSidebarTrigger ||
    state.hasOnboardingShell
  ) {
    return "authenticated";
  }

  if (state.pathname.includes("/login")) {
    return "login";
  }

  if (state.hasBootstrapRecoveryScreen) {
    return "recovery";
  }

  return "unresolved";
}

export async function readLoginSubmitState(
  page: Page
): Promise<LoginSubmitState> {
  return page.evaluate(() => {
    const submitButton = document.querySelector("button[type='submit']");

    return {
      disabled: submitButton?.hasAttribute("disabled") ?? false,
      ariaDisabled: submitButton?.getAttribute("aria-disabled") ?? null,
      text: submitButton?.textContent?.trim() ?? null,
      healthWarning:
        document.querySelector("#health-warning")?.textContent?.trim() ?? null,
      offlineWarning:
        document.querySelector("#offline-warning")?.textContent?.trim() ?? null,
      lockoutWarning:
        document.querySelector("#lockout-warning")?.textContent?.trim() ?? null,
      error:
        document.querySelector("#login-error")?.textContent?.trim() ?? null,
    };
  });
}

export async function waitForLoginFormReady(
  page: Page,
  timeout = LOGIN_READY_TIMEOUT_MS
): Promise<void> {
  await expect(page.locator("#email")).toBeVisible();
  await expect(page.locator("#password")).toBeVisible();

  await page.waitForFunction(
    () => {
      const submitButton = document.querySelector("button[type='submit']");

      return Boolean(
        (submitButton && !submitButton.hasAttribute("disabled")) ||
        document.querySelector("#health-warning") ||
        document.querySelector("#offline-warning") ||
        document.querySelector("#lockout-warning") ||
        document.querySelector("#login-error")
      );
    },
    { timeout }
  );

  const state = await readLoginSubmitState(page);
  const reason = describeLoginBlockingState(state);

  if (reason) {
    throw new Error(reason);
  }
}

export async function readAuthResolutionState(
  page: Page
): Promise<AuthResolutionState> {
  return page.evaluate(
    ({ bootstrapRecoverySelector, sidebarTriggerSelector }) => {
      const pathname = window.location.pathname;
      const hasOnboardingShell =
        /^\/onboarding(\/|$)/.test(pathname) &&
        Array.from(document.querySelectorAll("button")).some((btn) =>
          /sign out|abmelden|ausloggen/i.test((btn.textContent ?? "").trim())
        );
      return {
        pathname,
        hasUserMenu:
          document.querySelector('button[aria-label="User menu"]') !== null,
        hasSidebarTrigger:
          document.querySelector(sidebarTriggerSelector) !== null,
        hasOnboardingShell,
        hasBootstrapRecoveryScreen:
          document.querySelector(bootstrapRecoverySelector) !== null,
      };
    },
    {
      bootstrapRecoverySelector: BOOTSTRAP_RECOVERY_SELECTOR,
      sidebarTriggerSelector: AUTH_SIDEBAR_TRIGGER_SELECTOR,
    }
  );
}

export async function waitForAuthResolution(
  page: Page,
  timeout = AUTH_RESOLUTION_TIMEOUT_MS
): Promise<AuthResolution> {
  await page
    .waitForFunction(
      ({ bootstrapRecoverySelector, sidebarTriggerSelector }) => {
        const path = window.location.pathname;
        const onboardingShell =
          /^\/onboarding(\/|$)/.test(path) &&
          Array.from(document.querySelectorAll("button")).some((btn) =>
            /sign out|abmelden|ausloggen/i.test((btn.textContent ?? "").trim())
          );

        return (
          path.includes("/login") ||
          document.querySelector('button[aria-label="User menu"]') !== null ||
          document.querySelector(sidebarTriggerSelector) !== null ||
          document.querySelector(bootstrapRecoverySelector) !== null ||
          onboardingShell
        );
      },
      {
        bootstrapRecoverySelector: BOOTSTRAP_RECOVERY_SELECTOR,
        sidebarTriggerSelector: AUTH_SIDEBAR_TRIGGER_SELECTOR,
      },
      { timeout }
    )
    .catch(() => undefined);

  const state = await readAuthResolutionState(page);

  return describeAuthResolutionState(state);
}
