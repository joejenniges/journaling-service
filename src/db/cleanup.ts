import { lt } from "drizzle-orm";
import { getDb } from "./connection.js";
import { oauthTokens, oauthCodes, oauthPendingAuthorizations } from "./schema/index.js";
import { logger } from "../logger.js";

// WHY: Replaces MongoDB TTL indexes. Application code already checks expiry on read,
// so expired rows are functionally dead. This just prevents unbounded table growth.
// 15 minutes is infrequent enough to be negligible load, frequent enough to keep
// tables tidy. No pg_cron dependency needed.
const CLEANUP_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes

let timer: ReturnType<typeof setInterval> | null = null;

async function cleanup(): Promise<void> {
  try {
    const db = getDb();
    const now = new Date();

    await Promise.all([
      db.delete(oauthTokens).where(lt(oauthTokens.expiresAt, now)),
      db.delete(oauthCodes).where(lt(oauthCodes.expiresAt, now)),
      db.delete(oauthPendingAuthorizations).where(lt(oauthPendingAuthorizations.expiresAt, now)),
    ]);
  } catch (err) {
    logger.error({ err }, "TTL cleanup failed");
  }
}

export function startCleanup(): void {
  // Run once immediately, then on interval
  cleanup();
  timer = setInterval(cleanup, CLEANUP_INTERVAL_MS);
}

export function stopCleanup(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
