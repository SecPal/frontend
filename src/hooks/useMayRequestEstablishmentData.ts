// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { getAuthTransport } from "@/services/authTransport";
import { useUserCapabilities } from "./useUserCapabilities";

/** Resource pages use the current credential. The API authorizes the read. */
export function useMayRequestEstablishmentData(): boolean {
  const { organization } = useUserCapabilities();
  return organization || getAuthTransport().kind === "native-bridge";
}
