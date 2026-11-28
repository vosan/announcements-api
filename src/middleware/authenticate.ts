import type { RequestHandler } from "express";
import createError from "http-errors";
import { readToken } from "../tokens.ts";

declare global {
  namespace Express {
    interface Request {
      user?: { sub: number };
    }
  }
}

export const authenticate: RequestHandler = (req, _res, next) => {
  const match = /^Bearer +([^\s]+)$/i.exec(req.get("Authorization") ?? "");
  if (!match) throw createError(401, "Bearer token required");

  req.user = readToken(match[1], "access");
  next();
};
