import type { Request, Response, NextFunction } from "express";
import { OAuth2Client } from "google-auth-library";
import { config } from "../config.js";
import { AppError } from "./errors.js";
import { ERROR_CODES } from "../constants.js";
import type { UserInfo } from "../types.js";
import { logger } from "../logger.js";
import { verifySession } from "../services/sessions.js";

const oauthClient = new OAuth2Client(config.googleClientId);

/**
 * Authenticate a request and return the UserInfo.
 * Reusable by both REST middleware and MCP route handlers.
 *
 * Checks in order: dev header > our session token > Google token.
 */
export async function authenticateRequest(req: Request): Promise<UserInfo> {
  // Dev mode: accept X-Dev-User header as mock authentication
  if (config.nodeEnv === "development" && req.headers["x-dev-user"]) {
    return extractUserInfo(req.headers["x-dev-user"] as string);
  }

  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    throw new AppError(401, ERROR_CODES.UNAUTHORIZED, "Missing or invalid Authorization header");
  }

  const token = authHeader.slice(7);

  // Check our session tokens first (avoids round-trip to Google)
  const sessionUser = await verifySession(token);
  if (sessionUser) return sessionUser;

  return verifyGoogleToken(token);
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    req.user = await authenticateRequest(req);
    next();
  } catch (err) {
    if (err instanceof AppError) {
      next(err);
    } else {
      logger.warn({ err }, "Token verification failed");
      next(new AppError(401, ERROR_CODES.UNAUTHORIZED, "Invalid or expired token"));
    }
  }
}

export function requireOwnership(userIdParam?: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, ERROR_CODES.UNAUTHORIZED, "Not authenticated"));
      return;
    }
    // Ownership is checked at the service layer against the document's userId,
    // not from a URL param. This middleware just ensures the user is authenticated.
    next();
  };
}

async function verifyGoogleToken(
  token: string,
): Promise<UserInfo> {
  // Try as ID token first. verifyIdToken checks the audience itself, so this
  // branch is only ever satisfied by a token minted for our own client.
  try {
    const ticket = await oauthClient.verifyIdToken({
      idToken: token,
      audience: config.googleClientId,
    });
    const payload = ticket.getPayload();
    if (!payload?.email) throw new Error("No email in token payload");
    return extractUserInfo(payload.email);
  } catch (err) {
    // A rejected allowlist is a decision, not a failed parse. Without this the
    // 403 gets swallowed and retried as an access token, turning a clear
    // "not allowed" into a generic 401.
    if (err instanceof AppError) throw err;

    // Fall back to access token verification: the browser login uses
    // useGoogleLogin, which hands back an access token rather than an ID token.
    const tokenInfo = await oauthClient.getTokenInfo(token);
    return userFromTokenInfo(tokenInfo);
  }
}

/**
 * Turns Google's tokeninfo response into a user, refusing anything not minted
 * for this application.
 *
 * WHY the audience check: getTokenInfo only asks Google to describe a token.
 * Google will describe an access token issued to ANY client, and the response
 * still carries the user's email. Without comparing `aud` to our own client id,
 * a token minted for some unrelated application the user happened to sign into
 * would authenticate as that user here -- the holder of any other Google OAuth
 * client could read and write their entire journal corpus. The ID-token branch
 * above never had this problem because verifyIdToken takes an audience.
 *
 * Exported so the rule is testable without a live Google round trip.
 */
export function userFromTokenInfo(tokenInfo: {
  aud?: string;
  email?: string | undefined;
  email_verified?: boolean | undefined;
}): UserInfo {
  // Fail closed on a missing aud as well as a mismatched one: an empty
  // configured client id must not turn into a wildcard.
  if (!config.googleClientId || tokenInfo.aud !== config.googleClientId) {
    throw new AppError(
      401,
      ERROR_CODES.UNAUTHORIZED,
      "Token was not issued for this application",
    );
  }

  if (!tokenInfo.email) throw new Error("No email in token info");

  // Only an explicit false is a rejection. Access is keyed on the email
  // address, so an unverified one is an address the account never proved it
  // owns; absent means Google did not say, which is the historical shape.
  if (tokenInfo.email_verified === false) {
    throw new AppError(401, ERROR_CODES.UNAUTHORIZED, "Email address is not verified");
  }

  return extractUserInfo(tokenInfo.email);
}

export function extractUserInfo(email: string): UserInfo {
  // Normalize before every comparison: Google echoes back whatever casing the
  // user typed, and userId is derived from this, so unnormalized input would
  // fork one person's journals across "Joe@" and "joe@".
  const normalized = email.trim().toLowerCase();
  const [userId, domain] = normalized.split("@");
  if (!userId || !domain) throw new Error(`Invalid email format: ${email}`);

  // WHY two gates: ALLOWED_DOMAIN admits an entire Google Workspace domain,
  // which is meaningless for a single-user deployment on a personal gmail
  // account. Leaving it blank narrows access to ADMIN_EMAILS alone. With both
  // unset nobody gets in -- an unconfigured server must never be open to every
  // Google account on the internet.
  const domainAllowed = config.allowedDomain !== "" && domain === config.allowedDomain;
  const adminAllowed = config.adminEmails.includes(normalized);
  if (!domainAllowed && !adminAllowed) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, `${normalized} is not allowed`);
  }

  return { userId, email: normalized, domain };
}
