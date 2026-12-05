import "dotenv/config";
import cors from "cors";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import express from "express";
import type { ErrorRequestHandler } from "express";
import createError from "http-errors";
import { MulterError } from "multer";
import swaggerUi from "swagger-ui-express";
import { generateOpenApiDocument } from "./openapi.ts";
import announcements from "./routes/announcements.routes.ts";
import { createAuthRouter } from "./routes/auth.routes.ts";
import logger from "./logger.ts";

const handleError: ErrorRequestHandler = (error: unknown, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (createError.isHttpError(error) && error.type === "entity.parse.failed") {
    res.status(400).json({
      error: "Validation failed",
      details: { body: [{ path: [], message: "Invalid JSON format in request body" }] },
    });
    return;
  }

  if (error instanceof MulterError) {
    res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: error.message });
    return;
  }

  if (createError.isHttpError(error) && error.expose) {
    res.status(error.status).json({ error: error.message });
    return;
  }

  if (error && typeof error === "object" && "code" in error) {
    if (error.code === "P2025") {
      res.status(404).json({ error: "Resource not found" });
      return;
    }
    if (error.code === "P2002") {
      res.status(409).json({ error: "Unique constraint violation" });
      return;
    }
    if (error.code === "P2003") {
      res.status(400).json({ error: "Foreign key constraint failed" });
      return;
    }
  }

  req.log.error({ err: error }, "Request failed");
  res.status(500).json({ error: "Internal server error" });
};


export function createApp() {
  const app = express();
  const allowedOrigins = new Set(
    (process.env.ALLOWED_ORIGINS ?? "").split(",").map((origin) => origin.trim()).filter(Boolean),
  );

  app.use(pinoHttp({ logger }));
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        upgradeInsecureRequests: process.env.NODE_ENV === "production" ? [] : null,
      },
    },
  }));
  app.use(cors({
    origin(origin, callback) {
      if (origin && !allowedOrigins.has(origin)) {
        callback(createError(403, "Origin not allowed"));
        return;
      }
      callback(null, true);
    },
  }));
  app.use("/auth", createAuthRouter());
  app.use(express.json());
  app.use("/announcements", announcements);

  const openApiDocument = generateOpenApiDocument();
  app.get("/api-docs/openapi.json", (_req, res) => res.json(openApiDocument));
  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(openApiDocument));

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });
  app.use(handleError);
  return app;
}
