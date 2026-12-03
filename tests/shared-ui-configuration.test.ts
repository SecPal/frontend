// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cwd } from "node:process";
import { describe, expect, it } from "vitest";

const configuration: unknown = JSON.parse(
  readFileSync(resolve(cwd(), "components.json"), "utf8")
);

describe("shared UI configuration", () => {
  it("keeps shadcn project metadata aligned with the canonical UI layer", () => {
    expect(configuration).toEqual({
      $schema: "https://ui.shadcn.com/schema.json",
      style: "base-vega",
      rsc: false,
      tsx: true,
      tailwind: {
        config: "",
        css: "src/index.css",
        baseColor: "zinc",
        cssVariables: true,
      },
      aliases: {
        components: "@/components",
        ui: "@/ui",
        lib: "@/lib",
        hooks: "@/hooks",
        utils: "@/lib/utils",
      },
      iconLibrary: "lucide",
    });
  });
});
