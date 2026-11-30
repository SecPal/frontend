// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { I18nProvider } from "@lingui/react";
import { i18n } from "@lingui/core";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OrganizationPage } from "./OrganizationPage";
import { apiFetch } from "@/services/csrf";

vi.mock("@/services/csrf", () => ({ apiFetch: vi.fn() }));

function renderPage() {
  render(
    <I18nProvider i18n={i18n}>
      <OrganizationPage />
    </I18nProvider>
  );
}

describe("OrganizationPage", () => {
  beforeEach(() => {
    i18n.activate("en");
    vi.resetAllMocks();
  });

  it("reads only the authorized flat catalog and marks a closed establishment", async () => {
    vi.mocked(apiFetch).mockResolvedValue(
      Response.json([
        {
          id: "019d30f1-767e-7210-bc31-2b8c1985bb61",
          name: "Northern establishment",
          code: "N",
          address: {
            street: "Example Street 1",
            city: "Berlin",
            postal_code: "10115",
            country: "DE",
          },
          closed_at: null,
        },
        {
          id: "019d30f1-767e-7210-bc31-2b8c1985bb62",
          name: "Former establishment",
          code: null,
          address: {
            street: "Example Street 2",
            city: "Berlin",
            postal_code: "10115",
            country: "DE",
          },
          closed_at: "2026-03-01T10:00:00Z",
        },
      ])
    );

    renderPage();

    expect(await screen.findByText("Northern establishment")).toBeVisible();
    expect(screen.getByText("Former establishment")).toBeVisible();
    expect(screen.getByText("Closed")).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "Establishments" })
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /create|add|edit/i })
    ).toBeNull();
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/v1\/establishments$/u),
      expect.objectContaining({
        cache: "no-store",
        signal: expect.any(AbortSignal),
      })
    );
  });

  it("shows a successful empty catalog without an error", async () => {
    vi.mocked(apiFetch).mockResolvedValueOnce(Response.json([]));
    renderPage();

    expect(
      await screen.findByText("No establishments are visible.")
    ).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows a neutral error, then clears it when a retry succeeds", async () => {
    vi.mocked(apiFetch)
      .mockResolvedValueOnce(
        Response.json({ message: "private details" }, { status: 403 })
      )
      .mockResolvedValueOnce(Response.json([]));
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Establishments are unavailable."
    );
    expect(screen.queryByText("private details")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(
      await screen.findByText("No establishments are visible.")
    ).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
