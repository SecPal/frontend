// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { I18nProvider } from "@lingui/react";
import { i18n } from "@lingui/core";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthApiError } from "@/services/AuthApiError";
import {
  downloadPersonnelEvidence,
  listPersonnelEvidence,
} from "@/services/employmentApi";
import { PersonnelEvidencePanel } from "./PersonnelEvidencePanel";

const surface = vi.hoisted(() => ({ isAndroidSurface: false }));
vi.mock("@/platform/appSurface", () => ({
  get isAndroidSurface() {
    return surface.isAndroidSurface;
  },
}));
vi.mock("@/services/employmentApi");

function renderPanel() {
  render(
    <I18nProvider i18n={i18n}>
      <PersonnelEvidencePanel employeeId="emp-1" />
    </I18nProvider>
  );
}

describe("PersonnelEvidencePanel", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    surface.isAndroidSurface = false;
    i18n.activate("en");
  });

  it("renders authorized metadata and handles independent download denial", async () => {
    const user = userEvent.setup();
    vi.mocked(listPersonnelEvidence).mockResolvedValueOnce([
      {
        id: "evidence-1",
        classification: "agreement",
        title: "Allowed agreement",
        file_name: null,
      },
    ]);
    vi.mocked(downloadPersonnelEvidence).mockRejectedValueOnce(
      new AuthApiError("hidden storage details", undefined, 403)
    );
    renderPanel();

    expect(await screen.findByText("Allowed agreement")).toBeVisible();
    expect(downloadPersonnelEvidence).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Request download" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This document is unavailable for download."
    );
    expect(screen.queryByText("hidden storage details")).toBeNull();
    expect(downloadPersonnelEvidence).toHaveBeenCalledExactlyOnceWith(
      "emp-1",
      "evidence-1",
      expect.any(AbortSignal)
    );
  });

  it("shows Android metadata without a binary download action", async () => {
    surface.isAndroidSurface = true;
    vi.mocked(listPersonnelEvidence).mockResolvedValueOnce([
      {
        id: "evidence-1",
        classification: "agreement",
        title: "Allowed agreement",
        file_name: null,
      },
    ]);
    renderPanel();

    expect(await screen.findByText("Allowed agreement")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Request download" })
    ).toBeNull();
    expect(downloadPersonnelEvidence).not.toHaveBeenCalled();
  });

  it("shows a neutral unavailable state for rejected metadata", async () => {
    vi.mocked(listPersonnelEvidence).mockRejectedValueOnce(
      new AuthApiError("protected employee exists", undefined, 404)
    );
    renderPanel();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Documents are unavailable."
    );
    expect(screen.queryByText("No documents are visible.")).toBeNull();
    expect(screen.queryByText("protected employee exists")).toBeNull();
  });
});
