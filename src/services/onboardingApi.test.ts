// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from "vitest";
import * as csrf from "./csrf";
import {
  fetchOnboardingEmploymentStart,
  uploadOnboardingFile,
} from "./onboardingApi";

vi.mock("./csrf");

describe("uploadOnboardingFile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(csrf.apiFetch).mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        data: { id: "file-1", filename: "contract.pdf" },
      }),
    } as unknown as Response);
  });

  it("reuses a stable idempotency key when the same selected file is retried", async () => {
    const firstFile = new File(["contract"], "contract.pdf", {
      type: "application/pdf",
    });
    const secondFile = new File(["different"], "contract.pdf", {
      type: "application/pdf",
    });

    await uploadOnboardingFile("submission-1", firstFile, "contract");
    await uploadOnboardingFile("submission-1", firstFile, "contract");
    await uploadOnboardingFile("submission-1", secondFile, "contract");
    await uploadOnboardingFile("submission-1", firstFile, "banking_details");

    const formData = vi.mocked(csrf.apiFetch).mock.calls.map(([, options]) => {
      expect(options?.body).toBeInstanceOf(FormData);
      return options?.body as FormData;
    });
    const firstKey = formData[0]!.get("idempotency_key");
    const retryKey = formData[1]!.get("idempotency_key");
    const secondKey = formData[2]!.get("idempotency_key");
    const differentOperationKey = formData[3]!.get("idempotency_key");

    expect(firstKey).toEqual(expect.any(String));
    expect(String(firstKey)).toMatch(/^[A-Za-z0-9_-]{32,64}$/);
    expect(retryKey).toBe(firstKey);
    expect(secondKey).not.toBe(firstKey);
    expect(differentOperationKey).not.toBe(firstKey);
  });
});

describe("fetchOnboardingEmploymentStart", () => {
  const employeeId = "0193c0c4-9c00-7000-8000-000000000001";

  it.each([
    { status: "available", date: "2026-12-01" },
    { status: "missing", date: null },
    { status: "ambiguous", date: null },
  ])(
    "reads the selected employee response without a caller-supplied resource",
    async (employment_start) => {
      vi.mocked(csrf.apiFetch).mockResolvedValueOnce(
        Response.json({
          data: {
            employee_id: employeeId,
            status: "pre_contract",
            employment_start,
          },
        })
      );
      const signal = new AbortController().signal;

      await expect(
        fetchOnboardingEmploymentStart(employeeId, signal)
      ).resolves.toEqual(employment_start);
      expect(csrf.apiFetch).toHaveBeenLastCalledWith(
        expect.stringMatching(/\/v1\/onboarding\/steps$/),
        expect.objectContaining({ cache: "no-store", signal })
      );
    }
  );

  it("reads the server-selected employee under the authenticated native credential", async () => {
    const start = { status: "available", date: "2026-12-01" };
    vi.mocked(csrf.apiFetch).mockResolvedValueOnce(
      Response.json({
        data: {
          employee_id: employeeId,
          status: "pre_contract",
          employment_start: start,
        },
      })
    );
    const signal = new AbortController().signal;

    await expect(fetchOnboardingEmploymentStart(null, signal)).resolves.toEqual(
      start
    );
    expect(csrf.apiFetch).toHaveBeenLastCalledWith(
      expect.stringMatching(/\/v1\/onboarding\/steps$/u),
      expect.objectContaining({ cache: "no-store", signal })
    );
  });

  it("rejects a native response without a valid linked employee identity", async () => {
    vi.mocked(csrf.apiFetch).mockResolvedValueOnce(
      Response.json({
        data: {
          employee_id: "bad-id",
          status: "pre_contract",
          employment_start: { status: "available", date: "2026-12-01" },
        },
      })
    );
    await expect(
      fetchOnboardingEmploymentStart(null, new AbortController().signal)
    ).rejects.toThrow("Invalid linked onboarding employment start");
  });

  it.each([
    {
      employee_id: "other-employee",
      status: "pre_contract",
      employment_start: { status: "available", date: "2026-12-01" },
    },
    {
      employee_id: employeeId,
      status: "active",
      employment_start: { status: "available", date: "2026-12-01" },
    },
    {
      employee_id: employeeId,
      status: "pre_contract",
      employment_start: { status: "available", date: "2026-02-30" },
    },
    {
      employee_id: employeeId,
      status: "pre_contract",
      employment_start: { status: "ambiguous", date: "2026-12-01" },
    },
  ])(
    "fails closed on an invalid or foreign onboarding response",
    async (data) => {
      vi.mocked(csrf.apiFetch).mockResolvedValueOnce(Response.json({ data }));

      await expect(
        fetchOnboardingEmploymentStart(employeeId, new AbortController().signal)
      ).rejects.toThrow("Invalid linked onboarding employment start");
    }
  );
});
