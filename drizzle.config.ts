import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: ["./src/db/schema/journals.ts", "./src/db/schema/oauth.ts"],
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/journaling-service",
  },
});
