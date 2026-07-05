import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

// --- OAuth clients ---

export const oauthClients = pgTable(
  "oauth_clients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: varchar("client_id", { length: 255 }).notNull(),
    clientData: jsonb("client_data").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("client_id_unique").on(table.clientId),
  ],
);

// --- OAuth authorization codes ---

export const oauthCodes = pgTable(
  "oauth_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: varchar("code", { length: 255 }).notNull(),
    clientId: varchar("client_id", { length: 255 }).notNull(),
    codeChallenge: text("code_challenge").notNull(),
    redirectUri: text("redirect_uri").notNull(),
    state: text("state"),
    scopes: text("scopes").array().notNull().default([]),
    resource: text("resource"),
    userEmail: varchar("user_email", { length: 255 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("code_unique").on(table.code),
    index("code_expires").on(table.expiresAt),
  ],
);

// --- OAuth tokens ---

export const oauthTokens = pgTable(
  "oauth_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    token: varchar("token", { length: 255 }).notNull(),
    clientId: varchar("client_id", { length: 255 }).notNull(),
    scopes: text("scopes").array().notNull().default([]),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    resource: text("resource"),
    userEmail: varchar("user_email", { length: 255 }).notNull(),
    type: varchar("type", { length: 20 }).notNull(), // "access" | "refresh" | "session"
  },
  (table) => [
    uniqueIndex("token_unique").on(table.token),
    index("token_expires").on(table.expiresAt),
  ],
);

// --- OAuth pending authorizations ---

export const oauthPendingAuthorizations = pgTable(
  "oauth_pending_authorizations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    stateToken: varchar("state_token", { length: 255 }).notNull(),
    clientId: varchar("client_id", { length: 255 }).notNull(),
    codeChallenge: text("code_challenge").notNull(),
    redirectUri: text("redirect_uri").notNull(),
    state: text("state"),
    scopes: text("scopes").array().notNull().default([]),
    resource: text("resource"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("state_token_unique").on(table.stateToken),
    index("pending_auth_expires").on(table.expiresAt),
  ],
);
