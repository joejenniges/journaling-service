import "dotenv/config";

export const config = {
  port: parseInt(process.env.PORT || process.env.BACKEND_PORT || "3100", 10),
  databaseUrl: process.env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/journaling-service",
  googleClientId: process.env.GOOGLE_CLIENT_ID || "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
  // WHY blank default: an unset ALLOWED_DOMAIN means "no domain is trusted",
  // which narrows access to ADMIN_EMAILS alone. Defaulting to a real domain
  // here would silently grant every account in it on a fresh deployment.
  allowedDomain: (process.env.ALLOWED_DOMAIN || "").trim().toLowerCase(),
  serverUrl: process.env.SERVER_URL || "http://localhost:3100",
  // Lowercased so the allowlist and isAdmin checks are case-insensitive --
  // Google returns whatever casing the user typed at sign-in.
  adminEmails: (process.env.ADMIN_EMAILS || "").split(",").map(e => e.trim().toLowerCase()).filter(Boolean),
  logLevel: process.env.LOG_LEVEL || "info",
  nodeEnv: process.env.NODE_ENV || "development",
} as const;
