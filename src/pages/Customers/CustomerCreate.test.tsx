// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { I18nProvider } from "@lingui/react";
import { i18n } from "@lingui/core";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BrowserRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CustomerCreate from "./CustomerCreate";
import {
  fetchAddressLocalitySuggestions,
  fetchAddressStreetSuggestions,
} from "../../services/addressApi";
import * as customersApi from "../../services/customersApi";

vi.mock("../../services/customersApi");
vi.mock("../../services/addressApi");
const navigate = vi.fn();
const referenceMeta = {
  source: "OpenPLZ API Data",
  imported_at: "2026-10-18T00:00:00Z",
};
vi.mock("react-router", async () => ({
  ...(await vi.importActual("react-router")),
  useNavigate: () => navigate,
}));

function renderPage() {
  return render(
    <BrowserRouter>
      <I18nProvider i18n={i18n}>
        <CustomerCreate />
      </I18nProvider>
    </BrowserRouter>
  );
}

async function fillMasterData(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/customer name/i), "ACME GmbH");
  await user.type(screen.getByLabelText(/street/i), "Main Street 1");
  await user.type(screen.getByLabelText(/postal code/i), "10115");
  await user.type(screen.getByLabelText(/city/i), "Berlin");
}

describe("CustomerCreate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const emptySuggestions = { data: [], meta: referenceMeta };
    vi.mocked(fetchAddressLocalitySuggestions).mockResolvedValue(
      emptySuggestions
    );
    vi.mocked(fetchAddressStreetSuggestions).mockResolvedValue(
      emptySuggestions
    );
    vi.mocked(customersApi.createCustomer).mockResolvedValue({
      id: "customer-1",
      customer_number: "KD-1",
      name: "ACME GmbH",
      billing_address: {
        street: "Main Street 1",
        postal_code: "10115",
        city: "Berlin",
        country: "DE",
      },
      is_active: true,
      customer_establishments: [],
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });
  });

  it("creates only customer master data in the active membership", async () => {
    const user = userEvent.setup();
    renderPage();
    await fillMasterData(user);
    await user.click(screen.getByRole("button", { name: /create customer/i }));
    await waitFor(() => {
      expect(customersApi.createCustomer).toHaveBeenCalledExactlyOnceWith({
        name: "ACME GmbH",
        billing_address: expect.objectContaining({
          city: "Berlin",
          country: "DE",
        }),
        is_active: true,
        vat_id: null,
      });
    });
    expect(screen.queryByLabelText(/legal entity|establishment/i)).toBeNull();
  });

  it("shows only the neutral duplicate message", async () => {
    const user = userEvent.setup();
    vi.mocked(customersApi.createCustomer).mockRejectedValue(
      new Error("A matching record already exists.")
    );
    renderPage();
    await fillMasterData(user);
    await user.click(screen.getByRole("button", { name: /create customer/i }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("A matching record already exists.");
    expect(alert).not.toHaveTextContent(/existing customer|vat/i);
  });

  it("uses a street suggestion in the billing address and saves the house number", async () => {
    const user = userEvent.setup();
    vi.mocked(fetchAddressStreetSuggestions).mockResolvedValueOnce({
      data: [
        {
          name: "Grabstraße",
          postal_code: "13156",
          locality: "Berlin",
          borough: null,
          suburb: null,
          regional_key: null,
        },
      ],
      meta: referenceMeta,
    });
    renderPage();
    expect(
      screen.getByRole("combobox", { name: /country/i })
    ).toHaveTextContent("Germany");
    await user.type(screen.getByLabelText(/customer name/i), "ACME GmbH");
    const street = screen.getByLabelText(/street/i);
    await user.type(street, "Gra");
    await user.click(
      await screen.findByRole("option", { name: /Grabstraße/i })
    );
    const houseNumber = screen.getByLabelText(/house number/i);
    await waitFor(() => expect(houseNumber).toHaveFocus());
    await user.keyboard("12a");
    expect(street).toHaveValue("Grabstraße");
    await user.click(screen.getByRole("button", { name: /create customer/i }));

    await waitFor(() =>
      expect(customersApi.createCustomer).toHaveBeenCalledWith(
        expect.objectContaining({
          billing_address: {
            street: "Grabstraße",
            house_number: "12a",
            postal_code: "13156",
            city: "Berlin",
            country: "DE",
          },
        })
      )
    );
  });
});
