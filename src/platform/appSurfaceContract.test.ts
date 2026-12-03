// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import {
  createAppSurfaceBuildMetadata,
  getAppSurfaceMode,
  resolveAppSurface,
  serializeAppSurfaceBuildMetadata,
} from "./appSurfaceContract";

describe("appSurfaceContract", () => {
  it.each([
    ["web", false, "web"],
    ["android-mock", false, "android-mock"],
    ["android-native", true, "android-native"],
    ["", false, "web"],
    [undefined, false, "web"],
  ] as const)(
    "resolves %s with production=%s to %s",
    (configuredSurface, isProduction, expectedSurface) => {
      expect(resolveAppSurface(configuredSurface, isProduction)).toBe(
        expectedSurface
      );
    }
  );

  it("rejects android-mock during production build planning", () => {
    expect(() => resolveAppSurface("android-mock", true)).toThrow(
      'VITE_APP_SURFACE value "android-mock" is not allowed in production builds. Use a native or web surface.'
    );
  });

  it.each(["ios-mock", "ios-native"])(
    "rejects unavailable surface %s",
    (surface) => {
      expect(() => resolveAppSurface(surface, false)).toThrow(
        "Invalid VITE_APP_SURFACE value"
      );
    }
  );

  it("rejects invalid surface values before build/runtime setup continues", () => {
    expect(() => resolveAppSurface("desktop", false)).toThrow(
      'Invalid VITE_APP_SURFACE value "desktop". Expected one of: web, android-mock, android-native.'
    );
  });

  it.each([
    ["web", "web"],
    ["android-mock", "android"],
    ["android-native", "android"],
  ] as const)("maps %s to the %s Vite mode family", (surface, expectedMode) => {
    expect(getAppSurfaceMode(surface)).toBe(expectedMode);
  });

  it.each([
    ["web", "web", true],
    ["android-native", "android", true],
    ["android-mock", "preview", false],
  ] as const)(
    "creates deterministic metadata for the %s surface in %s mode",
    (surface, buildMode, production) => {
      const metadata = createAppSurfaceBuildMetadata(
        surface,
        buildMode,
        production
      );

      expect(metadata).toEqual({
        schemaVersion: 1,
        applicationSurface: surface,
        buildMode,
        production,
      });
      expect(serializeAppSurfaceBuildMetadata(metadata)).toBe(
        `{\n  "schemaVersion": 1,\n  "applicationSurface": "${surface}",\n  "buildMode": "${buildMode}",\n  "production": ${production}\n}\n`
      );
    }
  );
});
