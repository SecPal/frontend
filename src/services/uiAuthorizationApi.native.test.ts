// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "./csrf";
import {
  getMembershipUiAuthorization,
  getResourceUiAuthorization,
} from "./uiAuthorizationApi";

vi.mock("../platform/appSurface", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../platform/appSurface")>()),
  isAndroidSurface: true,
}));
vi.mock("./csrf");

const id = "0193c0c4-9c00-7000-8000-000000000001";
const context = {
  membership_id: id,
  checked_at: "2026-11-30T07:00:00Z",
  expires_at: "2026-11-30T07:00:30Z",
};

function installBridge() {
  const bridge = {
    login: vi.fn(),
    getCurrentUser: vi.fn(),
    logout: vi.fn(),
    getMembershipUiAuthorization: vi.fn(),
    getMembershipResourceUiAuthorization: vi.fn(),
  };
  vi.stubGlobal("SecPalNativeAuthBridge", bridge);
  return bridge;
}

afterEach(() => {
  expect(apiFetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe("Android membership UI authorization transport", () => {
  it("preserves scoped coverage through the dedicated native bridge", async () => {
    const bridge = installBridge();
    const authorization = {
      context,
      collections: {
        customers: "scoped",
        sites: "none",
        employees: "tenant",
        establishments: "tenant",
        activity_logs: "none",
      },
      targetless_actions: [],
      administration: {
        read: "none",
        assign_permission: "none",
        assign_role: "none",
        assign_scope: "none",
        revoke: "none",
      },
    };
    bridge.getMembershipUiAuthorization.mockResolvedValue({ authorization });

    await expect(
      getMembershipUiAuthorization(new AbortController().signal)
    ).resolves.toEqual(authorization);
    expect(bridge.getMembershipUiAuthorization).toHaveBeenCalledOnce();
  });

  it("preserves the distinction between an allowed resource and a denied one", async () => {
    const bridge = installBridge();
    const authorization = { context, actions: [] };
    bridge.getMembershipResourceUiAuthorization
      .mockResolvedValueOnce({ authorization })
      .mockResolvedValueOnce({ authorization: null });
    const signal = new AbortController().signal;

    await expect(
      getResourceUiAuthorization("employee", id, signal)
    ).resolves.toEqual(authorization);
    await expect(
      getResourceUiAuthorization("employee", id, signal)
    ).resolves.toBeNull();
    expect(bridge.getMembershipResourceUiAuthorization).toHaveBeenCalledWith(
      "employee",
      id
    );
    await expect(
      getResourceUiAuthorization("employee", "../other", signal)
    ).resolves.toBeNull();
    expect(bridge.getMembershipResourceUiAuthorization).toHaveBeenCalledTimes(
      2
    );
  });

  it("rejects malformed or unavailable projections", async () => {
    const signal = new AbortController().signal;
    await expect(getMembershipUiAuthorization(signal)).rejects.toThrow(
      "Invalid membership UI authorization"
    );
    installBridge().getMembershipResourceUiAuthorization.mockResolvedValue({
      authorization: { context, actions: ["customers.delete"] },
    });
    await expect(
      getResourceUiAuthorization("employee", id, signal)
    ).rejects.toThrow("Invalid membership UI authorization");
  });

  it("abandons a native response as soon as the caller cancels it", async () => {
    const bridge = installBridge();
    bridge.getMembershipUiAuthorization.mockReturnValue(new Promise(() => {}));
    const controller = new AbortController();
    const pending = getMembershipUiAuthorization(controller.signal);
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(bridge.getMembershipUiAuthorization).toHaveBeenCalledOnce();
  });
});
