import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

/**
 * config.ts reads process.env once at module load, so every case here has to
 * reset the module registry and re-import after setting the env. Importing
 * extractUserInfo at the top of the file would freeze one configuration for
 * the whole suite.
 */
async function loadExtractUserInfo(env: { ALLOWED_DOMAIN?: string; ADMIN_EMAILS?: string }) {
  vi.resetModules();
  process.env.ALLOWED_DOMAIN = env.ALLOWED_DOMAIN ?? "";
  process.env.ADMIN_EMAILS = env.ADMIN_EMAILS ?? "";
  const mod = await import("../auth.js");
  return mod.extractUserInfo;
}

const originalEnv = { ...process.env };

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  process.env = { ...originalEnv };
});

describe("extractUserInfo access control", () => {
  it("admits anyone in ALLOWED_DOMAIN when it is set", async () => {
    const extract = await loadExtractUserInfo({ ALLOWED_DOMAIN: "example.com" });

    expect(extract("someone@example.com")).toEqual({
      userId: "someone",
      email: "someone@example.com",
      domain: "example.com",
    });
  });

  it("rejects other domains when ALLOWED_DOMAIN is set", async () => {
    const extract = await loadExtractUserInfo({ ALLOWED_DOMAIN: "example.com" });

    expect(() => extract("someone@elsewhere.com")).toThrow(/not allowed/);
  });

  it("narrows access to ADMIN_EMAILS when ALLOWED_DOMAIN is blank", async () => {
    const extract = await loadExtractUserInfo({ ADMIN_EMAILS: "owner@gmail.com" });

    expect(extract("owner@gmail.com").email).toBe("owner@gmail.com");
    expect(() => extract("stranger@gmail.com")).toThrow(/not allowed/);
  });

  it("still admits admins from outside ALLOWED_DOMAIN", async () => {
    const extract = await loadExtractUserInfo({
      ALLOWED_DOMAIN: "example.com",
      ADMIN_EMAILS: "owner@gmail.com",
    });

    expect(extract("owner@gmail.com").email).toBe("owner@gmail.com");
    expect(extract("someone@example.com").email).toBe("someone@example.com");
  });

  // The important one: a server with neither setting must not be an open door
  // to every Google account on the internet.
  it("rejects everyone when both settings are blank", async () => {
    const extract = await loadExtractUserInfo({});

    expect(() => extract("anyone@gmail.com")).toThrow(/not allowed/);
    expect(() => extract("owner@example.com")).toThrow(/not allowed/);
  });

  it("matches and returns emails case-insensitively", async () => {
    const extract = await loadExtractUserInfo({ ADMIN_EMAILS: "Owner@Gmail.com" });

    const user = extract("  OWNER@gmail.COM ");
    expect(user.email).toBe("owner@gmail.com");
    expect(user.userId).toBe("owner");
    expect(user.domain).toBe("gmail.com");
  });

  it("rejects malformed addresses", async () => {
    const extract = await loadExtractUserInfo({ ADMIN_EMAILS: "owner@gmail.com" });

    expect(() => extract("not-an-email")).toThrow(/Invalid email format/);
  });
});
