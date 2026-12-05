import type { Request, RequestHandler } from "express";
import type { ZodType } from "zod";

type Source = "body" | "params" | "query";

function validate(
  source: Source,
  schema: ZodType,
  onInvalid?: (req: Request) => Promise<void>,
): RequestHandler {
  return async (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      await onInvalid?.(req);
      res.status(400).json({
        error: "Validation failed",
        details: {
          [source]: result.error.issues.map(({ path, message }) => ({ path, message })),
        },
      });
      return;
    }

    res.locals[source] = result.data;
    next();
  };
}

export const validateBody = (schema: ZodType, onInvalid?: (req: Request) => Promise<void>) =>
  validate("body", schema, onInvalid);
export const validateParams = (schema: ZodType) => validate("params", schema);
export const validateQuery = (schema: ZodType) => validate("query", schema);
