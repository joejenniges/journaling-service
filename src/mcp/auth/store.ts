import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { OAuthClientInformationFull } from "@modelcontextprotocol/sdk/shared/auth.js";
import type { OAuthRegisteredClientsStore } from "@modelcontextprotocol/sdk/server/auth/clients.js";
import { getDb } from "../../db/connection.js";
import {
  oauthClients,
  oauthCodes,
  oauthTokens,
  oauthPendingAuthorizations,
} from "../../db/schema/index.js";

// --- Types ---

export interface StoredAuthCode {
  clientId: string;
  codeChallenge: string;
  redirectUri: string;
  state?: string;
  scopes: string[];
  resource?: string;
  userEmail: string;
}

export interface StoredToken {
  clientId: string;
  scopes: string[];
  expiresAt: number; // ms since epoch
  resource?: string;
  userEmail: string;
  type: "access" | "refresh" | "session";
}

// --- Constants ---

const CODE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const PENDING_AUTH_TTL_MS = 10 * 60 * 1000; // 10 minutes
const ACCESS_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

// --- Pending authorization (state between /authorize -> Google callback) ---

export interface PendingAuthorization {
  clientId: string;
  codeChallenge: string;
  redirectUri: string;
  state?: string;
  scopes: string[];
  resource?: string;
}

// --- Clients Store (PostgreSQL) ---

export class PostgresClientsStore implements OAuthRegisteredClientsStore {
  async getClient(clientId: string): Promise<OAuthClientInformationFull | undefined> {
    const db = getDb();
    const row = await db.query.oauthClients.findFirst({
      where: eq(oauthClients.clientId, clientId),
    });
    if (!row) return undefined;
    return row.clientData as unknown as OAuthClientInformationFull;
  }

  async registerClient(client: OAuthClientInformationFull): Promise<OAuthClientInformationFull> {
    const db = getDb();
    await db.insert(oauthClients)
      .values({
        clientId: client.client_id,
        clientData: client as unknown as Record<string, unknown>,
        createdAt: new Date(),
      })
      .onConflictDoUpdate({
        target: oauthClients.clientId,
        set: {
          clientData: client as unknown as Record<string, unknown>,
          createdAt: new Date(),
        },
      });
    return client;
  }
}

// --- Auth Codes Store (PostgreSQL) ---

export class AuthCodesStore {
  async create(data: StoredAuthCode): Promise<string> {
    const db = getDb();
    const code = randomUUID();
    await db.insert(oauthCodes).values({
      code,
      clientId: data.clientId,
      codeChallenge: data.codeChallenge,
      redirectUri: data.redirectUri,
      state: data.state ?? null,
      scopes: data.scopes,
      resource: data.resource ?? null,
      userEmail: data.userEmail,
      expiresAt: new Date(Date.now() + CODE_TTL_MS),
    });
    return code;
  }

  async get(code: string): Promise<StoredAuthCode | undefined> {
    const db = getDb();
    const row = await db.query.oauthCodes.findFirst({
      where: eq(oauthCodes.code, code),
    });
    if (!row) return undefined;
    if (new Date() > row.expiresAt) {
      await db.delete(oauthCodes).where(eq(oauthCodes.code, code));
      return undefined;
    }
    return {
      clientId: row.clientId,
      codeChallenge: row.codeChallenge,
      redirectUri: row.redirectUri,
      state: row.state ?? undefined,
      scopes: row.scopes,
      resource: row.resource ?? undefined,
      userEmail: row.userEmail,
    };
  }

  async consume(code: string): Promise<StoredAuthCode | undefined> {
    const db = getDb();
    const [row] = await db.delete(oauthCodes)
      .where(eq(oauthCodes.code, code))
      .returning();
    if (!row) return undefined;
    if (new Date() > row.expiresAt) return undefined;
    return {
      clientId: row.clientId,
      codeChallenge: row.codeChallenge,
      redirectUri: row.redirectUri,
      state: row.state ?? undefined,
      scopes: row.scopes,
      resource: row.resource ?? undefined,
      userEmail: row.userEmail,
    };
  }
}

// --- Tokens Store (PostgreSQL) ---

export class TokensStore {
  async createAccessToken(
    clientId: string,
    userEmail: string,
    scopes: string[],
    resource?: string,
  ): Promise<string> {
    const db = getDb();
    const token = randomUUID();
    await db.insert(oauthTokens).values({
      token,
      clientId,
      scopes,
      expiresAt: new Date(Date.now() + ACCESS_TOKEN_TTL_MS),
      resource: resource ?? null,
      userEmail,
      type: "access",
    });
    return token;
  }

  async createRefreshToken(
    clientId: string,
    userEmail: string,
    scopes: string[],
    resource?: string,
  ): Promise<string> {
    const db = getDb();
    const token = randomUUID();
    await db.insert(oauthTokens).values({
      token,
      clientId,
      scopes,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
      resource: resource ?? null,
      userEmail,
      type: "refresh",
    });
    return token;
  }

  async get(token: string): Promise<StoredToken | undefined> {
    const db = getDb();
    const row = await db.query.oauthTokens.findFirst({
      where: eq(oauthTokens.token, token),
    });
    if (!row) return undefined;
    const expiresAtMs = row.expiresAt.getTime();
    if (Date.now() > expiresAtMs) {
      await db.delete(oauthTokens).where(eq(oauthTokens.token, token));
      return undefined;
    }
    return {
      clientId: row.clientId,
      scopes: row.scopes,
      expiresAt: expiresAtMs,
      resource: row.resource ?? undefined,
      userEmail: row.userEmail,
      type: row.type as "access" | "refresh" | "session",
    };
  }

  async delete(token: string): Promise<void> {
    const db = getDb();
    await db.delete(oauthTokens).where(eq(oauthTokens.token, token));
  }
}

// --- Pending Authorizations (Google OAuth state, PostgreSQL) ---

export class PendingAuthorizationsStore {
  async create(data: PendingAuthorization): Promise<string> {
    const db = getDb();
    const stateToken = randomUUID();
    await db.insert(oauthPendingAuthorizations).values({
      stateToken,
      clientId: data.clientId,
      codeChallenge: data.codeChallenge,
      redirectUri: data.redirectUri,
      state: data.state ?? null,
      scopes: data.scopes,
      resource: data.resource ?? null,
      expiresAt: new Date(Date.now() + PENDING_AUTH_TTL_MS),
    });
    return stateToken;
  }

  async consume(stateToken: string): Promise<PendingAuthorization | undefined> {
    const db = getDb();
    const [row] = await db.delete(oauthPendingAuthorizations)
      .where(eq(oauthPendingAuthorizations.stateToken, stateToken))
      .returning();
    if (!row) return undefined;
    if (new Date() > row.expiresAt) return undefined;
    return {
      clientId: row.clientId,
      codeChallenge: row.codeChallenge,
      redirectUri: row.redirectUri,
      state: row.state ?? undefined,
      scopes: row.scopes,
      resource: row.resource ?? undefined,
    };
  }
}

// --- Export constants for use in provider ---

export { ACCESS_TOKEN_TTL_MS };
