// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";

describe("app surface", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("defaults to the web surface", async () => {
    vi.stubEnv("VITE_APP_SURFACE", "");

    const surface = await import("./appSurface");

    expect(surface.appSurface).toBe("web");
    expect(surface.isWebSurface).toBe(true);
    expect(surface.isAndroidMockSurface).toBe(false);
    expect(surface.isAndroidNativeSurface).toBe(false);
    expect(surface.isAndroidSurface).toBe(false);
  });

  it("uses the build-resolved surface instead of parsing a decoy runtime value", async () => {
    vi.stubEnv("VITE_APP_SURFACE", "web");
    vi.stubGlobal("__SECPAL_RESOLVED_APP_SURFACE__", "android-native");

    const surface = await import("./appSurface");

    expect(surface.appSurface).toBe("android-native");
    expect(surface.isAndroidNativeSurface).toBe(true);
    expect(surface.isWebSurface).toBe(false);
  });

  it.each([
    [
      "android-mock",
      {
        isAndroidMockSurface: true,
        isAndroidNativeSurface: false,
        isAndroidSurface: true,
      },
    ],
    [
      "android-native",
      {
        isAndroidMockSurface: false,
        isAndroidNativeSurface: true,
        isAndroidSurface: true,
      },
    ],
  ] as const)("exposes flags for %s", async (configuredSurface, flags) => {
    vi.stubEnv("VITE_APP_SURFACE", configuredSurface);

    const surface = await import("./appSurface");

    expect(surface.appSurface).toBe(configuredSurface);
    expect(surface.isWebSurface).toBe(false);
    expect(surface.isAndroidMockSurface).toBe(flags.isAndroidMockSurface);
    expect(surface.isAndroidNativeSurface).toBe(flags.isAndroidNativeSurface);
    expect(surface.isAndroidSurface).toBe(flags.isAndroidSurface);
  });

  it("throws a clear error for invalid configured surfaces", async () => {
    vi.stubEnv("VITE_APP_SURFACE", "desktop");

    await expect(import("./appSurface")).rejects.toThrow(
      'Invalid VITE_APP_SURFACE value "desktop". Expected one of: web, android-mock, android-native.'
    );
  });

  it("rejects android-mock in production", async () => {
    vi.stubEnv("PROD", true);
    vi.stubEnv("VITE_APP_SURFACE", "android-mock");

    await expect(import("./appSurface")).rejects.toThrow(
      'VITE_APP_SURFACE value "android-mock" is not allowed in production builds. Use a native or web surface.'
    );
  });

  it("allows android-mock when a preview bundle runs with PROD=true", async () => {
    vi.stubEnv("PROD", true);
    vi.stubEnv("MODE", "preview");
    vi.stubEnv("VITE_APP_SURFACE", "android-mock");

    const surface = await import("./appSurface");

    expect(surface.appSurface).toBe("android-mock");
    expect(surface.isAndroidMockSurface).toBe(true);
  });
});
