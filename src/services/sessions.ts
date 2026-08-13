import { randomUUID } from "node:crypto";
import { eq, and, inArray } from "drizzle-orm";
import { oauthTokens } from "../db/schema/index.js";
import { getDb } from "../db/connection.js";
import { extractUserInfo } from "../middleware/auth.js";
import type { UserInfo } from "../types.js";

// WHY 7 days: Long enough that daily users don't get kicked out,
// short enough that a stolen token has limited window. Google
// access tokens only last ~1 hour which was way too aggressive
// for an internal tool.
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export async function createSession(user: UserInfo): Promise<{ token: string; expiresAt: Date }> {
  const db = getDb();
  const token = randomUUID();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(oauthTokens).values({
    token,
    clientId: "web-ui",
    scopes: [],
    expiresAt,
    userEmail: user.email,
    type: "session",
  });
  return { token, expiresAt };
}

/**
 * Accepts both web-UI session tokens and MCP OAuth **access** tokens.
 *
 * WHY access tokens count: they are issued by this server, carry
 * journals:read/journals:write, and are exactly the authority these endpoints
 * need -- but REST used to check `type='session'` only, so a perfectly valid,
 * unexpired MCP token got "Invalid or expired token". Both types are bare
 * UUIDs, so nothing about the token told the caller which kind they held, and
 * the natural next step (re-checking expiry and scopes) leads nowhere. This
 * also removes the reason bulk imports had to mint a session row by hand.
 *
 * Refresh tokens stay rejected: they exist to obtain access tokens, not to
 * authorize requests.
 */
export async function verifySession(token: string): Promise<UserInfo | null> {
  const db = getDb();
  const row = await db.query.oauthTokens.findFirst({
    where: and(
      eq(oauthTokens.token, token),
      inArray(oauthTokens.type, ["session", "access"]),
    ),
  });
  if (!row) return null;
  if (new Date() > row.expiresAt) {
    await db.delete(oauthTokens).where(eq(oauthTokens.token, token));
    return null;
  }
  try {
    return extractUserInfo(row.userEmail);
  } catch {
    return null;
  }
}
