// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { readIdentityLink } from "./identityLink";

const operationId = "0193c0c4-9c00-7000-8000-000000000001";

describe("single-use identity links", () => {
  it("reads the application-origin fragment and preserves the opaque verifier", () => {
    expect(
      readIdentityLink(`#operationId=${operationId}&token=opaque%2Btest%3D`)
    ).toEqual({
      operationId,
      token: "opaque+test=",
    });
  });

  it.each([
    `?operationId=${operationId}&token=query`,
    `#operationId=${operationId}&token=one&token=two`,
    `#operationId=${operationId}&operationId=${operationId}&token=one`,
    `#operationId=${operationId}&token=one&tenant_id=another`,
    `#operationId=${operationId}&token=`,
    "#operationId=..%2Fother&token=opaque",
    "#token=opaque",
  ])("rejects malformed or extraneous proof parameters", (fragment) => {
    expect(readIdentityLink(fragment)).toBeNull();
  });
});
