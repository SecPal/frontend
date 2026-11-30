// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { I18nProvider } from "@lingui/react";
import { i18n } from "@lingui/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUserCapabilities } from "@/hooks/useUserCapabilities";
import * as authTransport from "@/services/authTransport";
import { listCustomerLookups } from "@/services/customerDomainApi";
import { createSite } from "@/services/customersApi";
import { listEstablishments } from "@/services/establishmentApi";
import { establishmentFixture } from "@/testUtils/establishmentFixture";
import SiteCreate from "./SiteCreate";

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }));

vi.mock("@/services/customerDomainApi", () => ({
  listCustomerLookups: vi.fn(),
}));
vi.mock("@/services/customersApi", () => ({ createSite: vi.fn() }));
vi.mock("@/services/establishmentApi", () => ({ listEstablishments: vi.fn() }));
vi.mock("@/hooks/useUserCapabilities", () => ({
  useUserCapabilities: vi.fn(),
}));
vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useNavigate: () => navigate,
}));

function renderPage(path = "/sites/new") {
  render(
    <I18nProvider i18n={i18n}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/sites/new" element={<SiteCreate />} />
          <Route
            path="/sites/new/customer/:customerId"
            element={<SiteCreate />}
          />
        </Routes>
      </MemoryRouter>
    </I18nProvider>
  );
}

function fillSiteFields() {
  fireEvent.change(screen.getByLabelText(/site name/i), {
    target: { value: "Terminal" },
  });
  fireEvent.change(screen.getByLabelText(/^street/i), {
    target: { value: "Example Street" },
  });
  fireEvent.change(screen.getByLabelText(/^postal code/i), {
    target: { value: "10115" },
  });
  fireEvent.change(screen.getByLabelText(/^city/i), {
    target: { value: "Berlin" },
  });
}

describe("SiteCreate", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    i18n.activate("en");
    vi.mocked(useUserCapabilities).mockReturnValue({
      organization: true,
    } as ReturnType<typeof useUserCapabilities>);
    vi.mocked(listEstablishments).mockResolvedValue([
      establishmentFixture(),
      establishmentFixture({
        id: "closed",
        name: "Closed branch",
        closed_at: "2026-03-01T10:00:00Z",
      }),
    ]);
    vi.mocked(listCustomerLookups).mockResolvedValue([
      { id: "customer-1", name: "Customer One" },
    ]);
  });

  it("submits the final approved relationship after switching between eligible customers", async () => {
    const user = userEvent.setup();
    const establishment = establishmentFixture();
    vi.mocked(listCustomerLookups).mockResolvedValueOnce([
      { id: "customer-1", name: "Customer One" },
      { id: "customer-2", name: "Customer Two" },
    ]);
    vi.mocked(createSite).mockResolvedValue({
      id: "site-1",
      customer_id: "customer-2",
      establishment_id: establishment.id,
      site_number: "OBJ-2026-001",
      name: "Terminal",
      type: "permanent",
      address: establishment.address,
      is_active: true,
      is_expired: false,
      full_address: "Example Street, 10115 Berlin",
      created_at: "2026-03-01T10:00:00Z",
      updated_at: "2026-03-01T10:00:00Z",
    });
    renderPage();

    await screen.findByRole("option", { name: "Berlin" });
    await user.selectOptions(screen.getByLabelText("Establishment"), "est-1");
    await screen.findByRole("option", { name: "Customer One" });
    await user.selectOptions(screen.getByLabelText("Customer"), "customer-1");
    expect(screen.getByRole("button", { name: "Create Site" })).toBeEnabled();
    await user.selectOptions(screen.getByLabelText("Customer"), "customer-2");
    expect(screen.getByRole("button", { name: "Create Site" })).toBeEnabled();
    fillSiteFields();

    await user.click(screen.getByRole("button", { name: "Create Site" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/sites/site-1"));
    expect(listCustomerLookups).toHaveBeenCalledExactlyOnceWith(
      "est-1",
      expect.any(AbortSignal)
    );
    expect(createSite).toHaveBeenCalledExactlyOnceWith({
      customer_id: "customer-2",
      establishment_id: "est-1",
      name: "Terminal",
      type: "permanent",
      is_active: true,
      address: expect.objectContaining({
        street: "Example Street",
        postal_code: "10115",
        city: "Berlin",
      }),
    });
    expect(screen.queryByRole("option", { name: "Closed branch" })).toBeNull();
    expect(screen.queryByLabelText(/legal entity/i)).toBeNull();
  });

  describe("native establishment lookup", () => {
    beforeEach(() => {
      vi.mocked(useUserCapabilities).mockReturnValue({
        organization: false,
      } as ReturnType<typeof useUserCapabilities>);
      const browser = authTransport.getAuthTransport();
      vi.spyOn(authTransport, "getAuthTransport").mockReturnValue({
        ...browser,
        kind: "native-bridge",
      });
    });

    afterEach(() => vi.mocked(authTransport.getAuthTransport).mockRestore());

    it("loads the server-authorized catalog without a browser projection", async () => {
      const user = userEvent.setup();
      renderPage();

      await screen.findByRole("option", { name: "Berlin" });
      await user.selectOptions(screen.getByLabelText("Establishment"), "est-1");
      await user.selectOptions(
        screen.getByLabelText("Customer"),
        await screen.findByRole("option", { name: "Customer One" })
      );
      expect(listEstablishments).toHaveBeenCalledExactlyOnceWith(
        expect.any(AbortSignal)
      );
      expect(screen.getByRole("button", { name: "Create Site" })).toBeEnabled();
    });

    it("blocks assignment when the native server denies catalog access", async () => {
      vi.mocked(listEstablishments).mockRejectedValueOnce(
        new Error("scope projection denied")
      );
      renderPage();

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Establishment options are unavailable."
      );
      expect(
        screen.queryByText("scope projection denied")
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Create Site" })
      ).toBeDisabled();
      expect(listCustomerLookups).not.toHaveBeenCalled();
    });
  });

  it("blocks a preselected customer when its relationship is unavailable", async () => {
    const user = userEvent.setup();
    renderPage("/sites/new/customer/other-customer");

    await screen.findByRole("option", { name: "Berlin" });
    await user.selectOptions(screen.getByLabelText("Establishment"), "est-1");
    expect(
      await screen.findByText(
        "No eligible customers are visible for this establishment."
      )
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Create Site" })).toBeDisabled();
    expect(screen.queryByText("other-customer")).toBeNull();
    expect(createSite).not.toHaveBeenCalled();
  });

  it("keeps unavailable lookup data distinct from an empty list", async () => {
    vi.mocked(listEstablishments).mockRejectedValueOnce(
      new Error("private scope data")
    );
    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Establishment options are unavailable."
    );
    expect(screen.queryByText("private scope data")).toBeNull();
    expect(screen.getByRole("button", { name: "Create Site" })).toBeDisabled();
    expect(listCustomerLookups).not.toHaveBeenCalled();
  });
});
