import { Router } from "express";
import { healthRouter } from "./health.js";
import { journalRouter } from "./journals.js";
import { requireAuth } from "../middleware/auth.js";
import { config } from "../config.js";
import { createSession } from "../services/sessions.js";

const router = Router();

router.use(healthRouter);

// Exchange a Google token for a long-lived session token.
// Frontend calls this once after Google sign-in, then uses the session token
// for all subsequent requests (avoids 1-hour Google token expiry).
router.post("/auth/session", requireAuth, async (req, res, next) => {
  try {
    const session = await createSession(req.user!);
    res.json({
      token: session.token,
      expiresAt: session.expiresAt.toISOString(),
      user: {
        userId: req.user!.userId,
        email: req.user!.email,
        domain: req.user!.domain,
        isAdmin: config.adminEmails.includes(req.user!.email),
      },
    });
  } catch (err) {
    next(err);
  }
});

// User info endpoint (returns current user + admin status)
router.get("/me", requireAuth, (req, res) => {
  res.json({
    userId: req.user!.userId,
    email: req.user!.email,
    domain: req.user!.domain,
    isAdmin: config.adminEmails.includes(req.user!.email),
  });
});

router.use("/journals", journalRouter);

export { router as apiRouter };
