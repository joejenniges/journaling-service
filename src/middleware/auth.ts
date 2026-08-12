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
  // Try as ID token first
  try {
    const ticket = await oauthClient.verifyIdToken({
      idToken: token,
      audience: config.googleClientId,
    });
    const payload = ticket.getPayload();
    if (!payload?.email) throw new Error("No email in token payload");
    return extractUserInfo(payload.email);
  } catch {
    // Fall back to access token verification
    const tokenInfo = await oauthClient.getTokenInfo(token);
    if (!tokenInfo.email) throw new Error("No email in token info");
    return extractUserInfo(tokenInfo.email);
  }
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
