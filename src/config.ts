import "dotenv/config";

export const config = {
  port: parseInt(process.env.PORT || process.env.BACKEND_PORT || "3100", 10),
  databaseUrl: process.env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/journaling-service",
  googleClientId: process.env.GOOGLE_CLIENT_ID || "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
  allowedDomain: process.env.ALLOWED_DOMAIN || "jennig.es",
  serverUrl: process.env.SERVER_URL || "http://localhost:3100",
  adminEmails: (process.env.ADMIN_EMAILS || "").split(",").map(e => e.trim()).filter(Boolean),
  logLevel: process.env.LOG_LEVEL || "info",
  nodeEnv: process.env.NODE_ENV || "development",
} as const;
