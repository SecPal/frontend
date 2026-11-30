// SPDX-FileCopyrightText: 2026 SecPal Contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import Dexie, { type EntityTable } from "dexie";
import { DB_NAME, DB_VERSION } from "./db-constants";

export type AnalyticsEventType =
  | "page_view"
  | "button_click"
  | "form_submit"
  | "error"
  | "performance"
  | "feature_usage";

/**
 * Analytics event for offline tracking
 */
export interface AnalyticsEvent {
  id?: number;
  type: AnalyticsEventType;
  category: string;
  action: string;
  label?: string;
  value?: number;
  metadata?: Record<string, unknown>;
  timestamp: number;
  synced: boolean;
  sessionId: string;
  userId?: string;
}

export interface EncryptedVaultRecord {
  recordId: string;
  version: number;
  ciphertext: string;
  iv: string;
  authTag: string;
}

export interface EncryptedProfileRecord extends EncryptedVaultRecord {
  id: "profile";
}

export interface VaultWrappingKeyRecord {
  id: "native-auth-vault";
  key: CryptoKey;
}

export interface VaultAnalyticsRecord extends EncryptedVaultRecord {
  id?: number;
  synced: boolean;
  timestamp: number;
}

export const db = new Dexie(DB_NAME) as Dexie & {
  analytics: EntityTable<AnalyticsEvent, "id">;
  vaultProfile: EntityTable<EncryptedProfileRecord, "id">;
  vaultWrappingKeys: EntityTable<VaultWrappingKeyRecord, "id">;
  vaultAnalytics: EntityTable<VaultAnalyticsRecord, "id">;
};

// Schema version 11 - Adds encrypted vault-backed offline stores for long-term PII.
db.version(11).stores({
  analytics: "++id, synced, timestamp, sessionId, type",
  organizationalUnitCache: "id, type, parent_id, updated_at, cachedAt",
  vaultProfile: "id",
  vaultAnalytics: "++id, synced, timestamp",
  vaultOrganizationalUnitCache: "id, cachedAt, lastSynced",
});

// Schema version 12 - Restores indexed vault organizational-unit lookups.
// 0.x keeps the IndexedDB schema focused on the currently supported offline data.
db.version(12).stores({
  analytics: "++id, synced, timestamp, sessionId, type",
  organizationalUnitCache: "id, type, parent_id, updated_at, cachedAt",
  vaultProfile: "id",
  vaultAnalytics: "++id, synced, timestamp",
  vaultOrganizationalUnitCache:
    "id, type, parentLookupKey, parent_id, cachedAt, lastSynced",
});

// Schema version 13 - Adds a non-extractable WebCrypto fallback key for native auth vaults.
db.version(13).stores({
  analytics: "++id, synced, timestamp, sessionId, type",
  organizationalUnitCache: "id, type, parent_id, updated_at, cachedAt",
  vaultProfile: "id",
  vaultWrappingKeys: "id",
  vaultAnalytics: "++id, synced, timestamp",
  vaultOrganizationalUnitCache:
    "id, type, parentLookupKey, parent_id, cachedAt, lastSynced",
});

// The flat establishment catalog is fetched only for the current membership.
db.version(DB_VERSION).stores({
  organizationalUnitCache: null,
  vaultOrganizationalUnitCache: null,
});
