import type { Request, Response, NextFunction } from "express";
import type { ZodSchema } from "zod";
import { AppError } from "./errors.js";
import { ERROR_CODES } from "../constants.js";

type ValidationTarget = "body" | "query" | "params";

export function validate(schema: ZodSchema, target: ValidationTarget = "body") {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req[target]);
    if (!result.success) {
      next(
        new AppError(400, ERROR_CODES.VALIDATION_ERROR, "Invalid request", result.error.flatten()),
      );
      return;
    }
    req.validated = result.data;
    next();
  };
}

// Extend Express Request to hold validated data
declare global {
  namespace Express {
    interface Request {
      validated?: unknown;
      user?: {
        userId: string;
        email: string;
        domain: string;
      };
    }
  }
}
