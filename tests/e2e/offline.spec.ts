// SPDX-FileCopyrightText: 2025-2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { test, expect } from "./auth.setup";
import { isRemoteE2ETarget } from "./auth-helpers";

const supportsServiceWorkerOfflineFlows =
  Boolean(process.env.CI) || isRemoteE2ETarget();

test.describe("Offline Functionality", () => {
  test.describe("Offline Navigation", () => {
    test("should handle navigation to uncached pages gracefully", async ({
      authenticatedPage: page,
    }) => {
      test.skip(
        !supportsServiceWorkerOfflineFlows,
        "Requires preview/staging mode with an active service worker."
      );

      // Step 1: Start online
      await page.goto("/");
      await page.waitForLoadState("networkidle");

      // Step 2: Go offline immediately
      await page.context().setOffline(true);

      // Step 3: Try to navigate to a page that might not be cached
      // The service worker should serve index.html and React Router handles the route
      await page.goto("/settings");

      // Should either show the settings page (if cached) or an error state
      // We don't assert specific content, just that the app doesn't crash
      await page.waitForLoadState("domcontentloaded");

      // Go back online
      await page.context().setOffline(false);
    });
  });

  test.describe("Service Worker", () => {
    test("should activate service worker", async ({
      authenticatedPage: page,
    }) => {
      test.skip(
        !supportsServiceWorkerOfflineFlows,
        "Requires preview/staging mode with an active service worker."
      );

      await page.goto("/");
      await page.waitForLoadState("networkidle");

      // Check if service worker is registered
      const swRegistered = await page.evaluate(async () => {
        if ("serviceWorker" in navigator) {
          const registration = await navigator.serviceWorker.ready;
          return registration.active !== null;
        }
        return false;
      });

      expect(swRegistered).toBe(true);
    });

    test("should cache static assets", async ({ authenticatedPage: page }) => {
      test.skip(
        !supportsServiceWorkerOfflineFlows,
        "Requires preview/staging mode with an active service worker."
      );

      // Load page online
      await page.goto("/");
      await page.waitForLoadState("networkidle");

      // Go offline
      await page.context().setOffline(true);

      // Reload - should still work due to cached assets
      await page.reload();
      await page.waitForLoadState("domcontentloaded");

      // Page should have loaded (at least the HTML structure)
      const body = page.locator("body");
      await expect(body).toBeVisible();

      // Go back online
      await page.context().setOffline(false);
    });
  });
});
