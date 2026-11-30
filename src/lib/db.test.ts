// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import Dexie from "dexie";
import { describe, expect, it } from "vitest";
import { db } from "./db";
import { DB_NAME, DB_VERSION } from "./db-constants";

describe("IndexedDB schema", () => {
  it("uses the current shared schema and only the retained stores", () => {
    expect(db.name).toBe(DB_NAME);
    expect(db.verno).toBe(DB_VERSION);
    expect(db.tables.map((table) => table.name).sort()).toEqual([
      "analytics",
      "vaultAnalytics",
      "vaultProfile",
      "vaultWrappingKeys",
    ]);
  });

  it("removes both hierarchy stores from an installed database and preserves the vault", async () => {
    await db.delete();
    const previous = new Dexie(DB_NAME);
    previous.version(13).stores({
      analytics: "++id, synced, timestamp, sessionId, type",
      organizationalUnitCache: "id, type, parent_id, updated_at, cachedAt",
      vaultProfile: "id",
      vaultWrappingKeys: "id",
      vaultAnalytics: "++id, synced, timestamp",
      vaultOrganizationalUnitCache:
        "id, type, parentLookupKey, parent_id, cachedAt, lastSynced",
    });
    try {
      await previous.table("organizationalUnitCache").put({ id: "legacy" });
      await previous
        .table("vaultOrganizationalUnitCache")
        .put({ id: "legacy" });
      const profile = {
        id: "profile",
        recordId: "test",
        version: 1,
        ciphertext: "fixture",
        iv: "fixture",
        authTag: "fixture",
      };
      await previous.table("vaultProfile").put(profile);
      previous.close();

      await db.open();

      expect(
        db.backendDB().objectStoreNames.contains("organizationalUnitCache")
      ).toBe(false);
      expect(
        db.backendDB().objectStoreNames.contains("vaultOrganizationalUnitCache")
      ).toBe(false);
      expect(await db.vaultProfile.get("profile")).toEqual(profile);
    } finally {
      previous.close();
      await db.delete();
    }
  });
});
