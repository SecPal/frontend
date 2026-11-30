// SPDX-FileCopyrightText: 2025-2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { I18nProvider } from "@lingui/react";
import { i18n } from "@lingui/core";
import { ProfilePage } from "./ProfilePage";
import { AuthContext, type AuthContextType } from "../../contexts/auth-context";

// Helper to render with all required providers
const renderWithProviders = (
  component: React.ReactNode,
  authValue?: Partial<AuthContextType>
) => {
  const defaultAuthValue: AuthContextType = {
    user: {
      id: "1",
      name: "John Doe",
      email: "john.doe@secpal.dev",
      roles: ["user"],
      permissions: ["users.read"],
    },
    isAuthenticated: true,
    isLoading: false,
    bootstrapRecoveryReason: null,
    login: vi.fn(),
    logout: vi.fn(),
    retryBootstrap: vi.fn(),
    hasPermission: vi.fn().mockReturnValue(false),
    hasOrganizationalAccess: vi.fn().mockReturnValue(false),
    ...authValue,
  };

  return render(
    <AuthContext.Provider value={defaultAuthValue}>
      <I18nProvider i18n={i18n}>
        <MemoryRouter>{component}</MemoryRouter>
      </I18nProvider>
    </AuthContext.Provider>
  );
};

describe("ProfilePage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Setup i18n with English locale
    i18n.load("en", {});
    i18n.activate("en");
  });

  it("renders the profile page with heading", () => {
    renderWithProviders(<ProfilePage />);

    expect(
      screen.getByRole("heading", { name: /my profile/i })
    ).toBeInTheDocument();
  });

  it("displays the user name", () => {
    renderWithProviders(<ProfilePage />);

    // Name appears twice: in avatar section and description list
    const nameElements = screen.getAllByText("John Doe");
    expect(nameElements.length).toBeGreaterThanOrEqual(1);
  });

  it("displays the user email", () => {
    renderWithProviders(<ProfilePage />);

    // Email appears twice: in avatar section and description list
    const emailElements = screen.getAllByText("john.doe@secpal.dev");
    expect(emailElements.length).toBeGreaterThanOrEqual(1);
  });

  it("displays name label", () => {
    renderWithProviders(<ProfilePage />);

    expect(screen.getByText(/name/i)).toBeInTheDocument();
  });

  it("displays email label", () => {
    renderWithProviders(<ProfilePage />);

    expect(screen.getByText("Email", { exact: true })).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Change email address" })
    ).toHaveAttribute("href", "/account/change-email");
  });

  it("has proper heading hierarchy", () => {
    renderWithProviders(<ProfilePage />);

    const mainHeading = screen.getByRole("heading", { name: /my profile/i });
    expect(mainHeading.tagName).toBe("H1");
  });

  it("displays user initials in avatar", () => {
    renderWithProviders(<ProfilePage />);

    // Avatar should show initials "JD" for John Doe
    expect(screen.getByText("JD")).toBeInTheDocument();
  });

  it("handles user with single name", () => {
    renderWithProviders(<ProfilePage />, {
      user: {
        id: "2",
        name: "Alice",
        email: "alice@secpal.dev",
      },
    });

    // Name appears multiple times in UI
    const nameElements = screen.getAllByText("Alice");
    expect(nameElements.length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("A")).toBeInTheDocument(); // Single initial
  });

  it("handles missing user gracefully", () => {
    renderWithProviders(<ProfilePage />, {
      user: null,
      isAuthenticated: false,
    });

    // Should still render without crashing
    expect(
      screen.getByRole("heading", { name: /my profile/i })
    ).toBeInTheDocument();
    // Fallback avatar initial should be displayed
    expect(screen.getByText("U")).toBeInTheDocument();
  });

  it("handles user with empty name", () => {
    renderWithProviders(<ProfilePage />, {
      user: {
        id: "3",
        name: "",
        email: "empty@secpal.dev",
      },
    });

    // Should show fallback initial for empty name
    expect(screen.getByText("U")).toBeInTheDocument();
  });

  it("handles user with whitespace-only name", () => {
    renderWithProviders(<ProfilePage />, {
      user: {
        id: "4",
        name: "   ",
        email: "whitespace@secpal.dev",
      },
    });

    // Should show fallback initial for whitespace-only name
    expect(screen.getByText("U")).toBeInTheDocument();
  });

  it("keeps the profile surface on canonical theme tokens", () => {
    renderWithProviders(<ProfilePage />);

    const heading = screen.getByRole("heading", { name: /my profile/i });
    const description = screen.getByText(/view your account information/i);
    const divider =
      heading.parentElement?.parentElement?.querySelector("div.border-t");
    const avatar = screen.getByText("JD");
    const email = screen.getAllByText("john.doe@secpal.dev")[0];

    if (!email) {
      throw new Error("Expected profile email to be rendered");
    }
    expect(heading).toHaveClass("text-foreground");
    expect(description).toHaveClass("text-muted-foreground");
    expect(divider).toHaveClass("border-border");
    expect(avatar).toHaveClass("bg-muted", "text-foreground");
    expect(email).toHaveClass("text-muted-foreground");

    expect(heading.className).not.toContain("text-zinc-950");
    expect(description.className).not.toContain("text-zinc-600");
    expect(avatar.className).not.toContain("bg-zinc-950");
    expect(email.className).not.toContain("text-zinc-500");
  });
});
