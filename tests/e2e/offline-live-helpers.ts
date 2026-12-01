// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, type BrowserContext, type Page } from "@playwright/test";
import type {
  MembershipContext,
  MembershipUiAuthorization,
  UiResourceAction,
} from "../../src/types/api";
import {
  authorizationContext,
  membershipAuthorization,
  testMembershipId,
} from "../../src/testUtils/membershipUiAuthorizationFixture";
import { establishmentFixture } from "../../src/testUtils/establishmentFixture";
import {
  OFFLINE_SESSION_DB_NAME,
  OFFLINE_SESSION_STATE_KEY,
  OFFLINE_SESSION_STORE_NAME,
} from "../../src/lib/offlineSessionState";
import { installStoredAuthUser } from "../utils/passkeyAuthStorage";
import {
  resolvePlaywrightApiBaseUrl,
  resolvePlaywrightBaseUrl,
} from "./target-urls";
import { isRemoteE2ETarget, waitForLoginFormReady } from "./auth-helpers";

const MOCK_XSRF_TOKEN = "test-xsrf-token";
const MOCK_SESSION_COOKIE_NAME = "secpal-playwright-session";

function getMockCookieHostname(url: string | undefined): string | null {
  if (!url || !isRemoteE2ETarget(url)) {
    return null;
  }

  return new URL(url).hostname;
}

export function getMockCookieDomains(
  baseUrl = resolvePlaywrightBaseUrl(),
  apiBaseUrl = resolvePlaywrightApiBaseUrl()
): string[] {
  const domains = new Set<string>();
  const baseHostname = getMockCookieHostname(baseUrl);
  const apiHostname = getMockCookieHostname(apiBaseUrl);

  if (baseHostname) {
    domains.add(baseHostname);
  }

  if (apiHostname) {
    domains.add(apiHostname);
  }

  if (domains.size === 0) {
    domains.add("localhost");
  }

  return [...domains];
}

function shouldUseSecureMockCookies(): boolean {
  return getMockCookieDomains().every((domain) => domain !== "localhost");
}

async function ensureMockXsrfCookie(context: BrowserContext): Promise<void> {
  const secure = shouldUseSecureMockCookies();

  await context.addCookies(
    getMockCookieDomains().map((domain) => ({
      name: "XSRF-TOKEN",
      value: MOCK_XSRF_TOKEN,
      domain,
      path: "/",
      sameSite: "Lax" as const,
      secure,
      httpOnly: false,
    }))
  );
}

export const offlineLiveMockUser = {
  id: "019d30f1-767e-7210-bc31-2b8c1985bb42",
  name: "Jane Example",
  email: "test@example.com",
  emailVerified: true,
  roles: ["Manager"],
  permissions: [],
  hasCustomerAccess: true,
  hasSiteAccess: true,
};

export function buildOfflineLiveMockUser(
  overrides: Partial<typeof offlineLiveMockUser> = {}
) {
  return {
    ...offlineLiveMockUser,
    ...overrides,
  };
}

async function ensureMockSessionCookie(
  context: BrowserContext,
  value = "authenticated"
): Promise<void> {
  const secure = shouldUseSecureMockCookies();

  await context.addCookies(
    getMockCookieDomains().map((domain) => ({
      name: MOCK_SESSION_COOKIE_NAME,
      value,
      domain,
      path: "/",
      sameSite: "Lax" as const,
      secure,
      httpOnly: true,
    }))
  );
}

function requestHasMockSessionCookie(cookieHeader: string | null): boolean {
  if (!cookieHeader) {
    return false;
  }

  return cookieHeader
    .split(";")
    .some(
      (cookie) => cookie.trim() === `${MOCK_SESSION_COOKIE_NAME}=authenticated`
    );
}

export const selectedMembershipFixture: MembershipContext = {
  preference: "ask",
  memberships: [
    {
      membership_id: testMembershipId,
      tenant_name: "Workspace One",
      status: "active",
      selected: true,
    },
  ],
};

type MockUiAuthorization = Pick<
  MembershipUiAuthorization,
  "collections" | "targetless_actions"
>;
type MockResourceAuthorization = Record<string, UiResourceAction[]>;

export async function installMockAuthRoutes(
  context: BrowserContext,
  user = offlineLiveMockUser,
  initialMembershipContext: MembershipContext = {
    preference: "ask",
    memberships: [],
  },
  ui?: {
    collections: Partial<MockUiAuthorization["collections"]>;
    targetlessActions?: MockUiAuthorization["targetless_actions"];
    resources?: MockResourceAuthorization;
  }
): Promise<void> {
  let membershipContext = initialMembershipContext;
  const identity = {
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
  };
  await ensureMockXsrfCookie(context);

  await context.route("**/health/ready", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "ready",
        checks: {
          database: "ok",
          tenant_keys: "ok",
          kek_file: "ok",
        },
        timestamp: new Date().toISOString(),
      }),
    });
  });

  await context.route("**/sanctum/csrf-cookie", async (route) => {
    await ensureMockXsrfCookie(context);

    const isHttps = isRemoteE2ETarget();
    await route.fulfill({
      status: 204,
      headers: {
        "set-cookie": `XSRF-TOKEN=${MOCK_XSRF_TOKEN}; Path=/; SameSite=Lax${isHttps ? "; Secure" : ""}`,
      },
      body: "",
    });
  });

  await context.route("**/v1/auth/login", async (route) => {
    const requestBody = route.request().postDataJSON() as
      { email?: string } | undefined;

    if (requestBody?.email?.startsWith("wrong-user@")) {
      await route.fulfill({
        status: 422,
        contentType: "application/json",
        body: JSON.stringify({
          message: "Invalid credentials.",
          errors: {
            email: ["Invalid credentials."],
          },
        }),
      });

      return;
    }

    const isHttps = isRemoteE2ETarget();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: {
        "set-cookie": `${MOCK_SESSION_COOKIE_NAME}=authenticated; Path=/; SameSite=Lax${isHttps ? "; Secure" : ""}; HttpOnly`,
      },
      body: JSON.stringify({
        user: identity,
        membership_context: membershipContext,
      }),
    });
  });

  await context.route("**/v1/me", async (route) => {
    if (
      !requestHasMockSessionCookie(await route.request().headerValue("cookie"))
    ) {
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ message: "Unauthenticated." }),
      });

      return;
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(identity),
    });
  });

  await context.route("**/v1/auth/membership-context", async (route) => {
    const signedIn = requestHasMockSessionCookie(
      await route.request().headerValue("cookie")
    );
    if (signedIn && route.request().method() === "PUT") {
      const { membership_id } = route.request().postDataJSON() as {
        membership_id: string;
      };
      const target = membershipContext.memberships.find(
        (member) =>
          member.membership_id === membership_id && member.status === "active"
      );
      if (!target) {
        await route.fulfill({
          status: 404,
          json: { message: "Unavailable." },
          headers: { "cache-control": "no-store" },
        });
        return;
      }
      membershipContext = {
        ...membershipContext,
        memberships: membershipContext.memberships.map((member) => ({
          ...member,
          selected: member === target,
        })),
      };
    }
    await route.fulfill({
      status: signedIn ? 200 : 401,
      json: signedIn ? membershipContext : { message: "Unauthenticated." },
      headers: { "cache-control": "no-store" },
    });
  });

  await context.route(
    "**/v1/auth/membership-context/ui-authorization**",
    async (route) => {
      const signedIn = requestHasMockSessionCookie(
        await route.request().headerValue("cookie")
      );
      const selected = membershipContext.memberships.find(
        (member) => member.selected && member.status === "active"
      );
      const resource = new URL(route.request().url()).pathname.split(
        "/ui-authorization/"
      )[1];
      const context = {
        ...authorizationContext(),
        membership_id: selected?.membership_id,
      };
      const actions =
        resource === undefined ? undefined : ui?.resources?.[resource];
      const authorization =
        selected && ui
          ? resource === undefined
            ? {
                ...membershipAuthorization(ui.collections),
                context,
                targetless_actions: ui.targetlessActions ?? [],
              }
            : actions === undefined
              ? null
              : { context, actions }
          : null;
      await route.fulfill({
        status: signedIn ? 200 : 401,
        json: signedIn ? { authorization } : { message: "Unauthenticated." },
        headers: { "cache-control": "no-store" },
      });
    }
  );

  await context.route("**/v1/auth/logout", async (route) => {
    const isHttps = isRemoteE2ETarget();
    await route.fulfill({
      status: 204,
      headers: {
        "set-cookie": `${MOCK_SESSION_COOKIE_NAME}=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax${isHttps ? "; Secure" : ""}; HttpOnly`,
      },
      body: "",
    });
  });

  await context.route("**/v1/customers**", async (route) => {
    if (
      !requestHasMockSessionCookie(await route.request().headerValue("cookie"))
    ) {
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ message: "Unauthenticated." }),
      });

      return;
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [],
        meta: {
          current_page: 1,
          last_page: 1,
          per_page: 15,
          total: 0,
        },
      }),
    });
  });
}

export const offlineLiveMockEstablishment = establishmentFixture({
  id: "0193c0c4-9c00-7000-8000-000000000022",
  name: "Bremen Establishment",
});

export async function installMockEstablishmentRoutes(context: BrowserContext) {
  await context.route("**/v1/establishments", (route) =>
    route.fulfill({
      json: [offlineLiveMockEstablishment],
      headers: { "cache-control": "no-store" },
    })
  );
}

export async function accessWorkerSessionState(
  page: Page,
  isAuthenticated?: boolean
): Promise<unknown> {
  return page.evaluate(
    ({ databaseName, storeName, key, isAuthenticated }) =>
      new Promise<unknown>((resolve, reject) => {
        const connection = indexedDB.open(databaseName, 1);
        connection.onupgradeneeded = () =>
          connection.result.createObjectStore(storeName);
        connection.onerror = () => reject(connection.error);
        connection.onsuccess = () => {
          const database = connection.result;
          const reading = isAuthenticated === undefined;
          const transaction = database.transaction(
            storeName,
            reading ? "readonly" : "readwrite"
          );
          const store = transaction.objectStore(storeName);
          const request = reading
            ? store.get(key)
            : store.put({ isAuthenticated }, key);
          transaction.onabort = () => {
            database.close();
            reject(transaction.error);
          };
          transaction.oncomplete = () => {
            database.close();
            resolve(reading ? request.result : undefined);
          };
        };
      }),
    {
      databaseName: OFFLINE_SESSION_DB_NAME,
      storeName: OFFLINE_SESSION_STORE_NAME,
      key: OFFLINE_SESSION_STATE_KEY,
      isAuthenticated,
    }
  );
}

export async function ensureActiveServiceWorker(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle");

  await page.evaluate(async () => {
    if (!("serviceWorker" in navigator)) {
      return;
    }

    await navigator.serviceWorker.ready;
  });

  const hasController = await page.evaluate(() => {
    return (
      "serviceWorker" in navigator &&
      navigator.serviceWorker.controller !== null
    );
  });

  if (!hasController) {
    await page.reload();
    await page.waitForLoadState("networkidle");
  }
}

export async function loginWithMockedBrowserSession(page: Page): Promise<void> {
  await page.goto("/login");
  await ensureActiveServiceWorker(page);

  await page.locator("#email").fill(offlineLiveMockUser.email);
  await page.locator("#password").fill("password");
  await waitForLoginFormReady(page);
  await page
    .getByRole("button", { name: /log in|anmelden|einloggen/i })
    .click();

  await expect(page).toHaveURL(/\/$/);
}

export async function installStoredMockBrowserSession(
  page: Page,
  user = offlineLiveMockUser
): Promise<void> {
  await ensureMockXsrfCookie(page.context());
  await ensureMockSessionCookie(page.context());
  await installStoredAuthUser(page, user, MOCK_XSRF_TOKEN);
}
