import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validation.js";
import {
  SearchQuerySchema,
  ListJournalsSchema,
  GetContentQuerySchema,
  UpsertJournalSchema,
  UpdateJournalSchema,
} from "../schemas.js";
import type { SearchQuery, ListJournals, UpsertJournal, UpdateJournal } from "../schemas.js";
import { config } from "../config.js";
import * as journalService from "../services/journal.js";
import * as searchService from "../services/search.js";
import { AppError } from "../middleware/errors.js";
import { ERROR_CODES } from "../constants.js";

const router = Router();

function getIdParam(params: Record<string, string | string[]>): string {
  const id = params.id;
  if (Array.isArray(id)) return id[0];
  return id;
}

// All journal routes require authentication
router.use(requireAuth);

// List journals (no search query required)
router.get("/", validate(ListJournalsSchema, "query"), async (req, res, next) => {
  try {
    const result = await journalService.listJournals(req.validated as ListJournals);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Search journals
router.get("/search", validate(SearchQuerySchema, "query"), async (req, res, next) => {
  try {
    const result = await searchService.search(req.validated as SearchQuery);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Get journal content
router.get("/:id", async (req, res, next) => {
  try {
    const id = getIdParam(req.params);
    const query = GetContentQuerySchema.parse(req.query);
    const result = await journalService.getContent(id, query.section, query.sectionIndex);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Create journal
router.post("/", validate(UpsertJournalSchema, "body"), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, ERROR_CODES.UNAUTHORIZED, "Not authenticated");
    const result = await journalService.createJournal(req.validated as UpsertJournal, req.user);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

// Update journal
router.put("/:id", validate(UpdateJournalSchema, "body"), async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, ERROR_CODES.UNAUTHORIZED, "Not authenticated");
    const id = getIdParam(req.params);
    const isAdmin = config.adminEmails.includes(req.user.email);
    const result = await journalService.updateJournal(
      id,
      req.validated as UpdateJournal,
      req.user,
      isAdmin,
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Delete journal (soft delete)
router.delete("/:id", async (req, res, next) => {
  try {
    if (!req.user) throw new AppError(401, ERROR_CODES.UNAUTHORIZED, "Not authenticated");
    const id = getIdParam(req.params);
    const isAdmin = config.adminEmails.includes(req.user.email);
    await journalService.deleteJournal(id, req.user, isAdmin);
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

export { router as journalRouter };
