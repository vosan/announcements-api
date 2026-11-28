import express from "express";
import type { ErrorRequestHandler } from "express";
import createError from "http-errors";
import swaggerUi from "swagger-ui-express";
import { generateOpenApiDocument } from "./openapi.ts";
import announcements from "./routes/announcements.routes.ts";
import auth from "./routes/auth.routes.ts";

const app = express();

app.use(express.json());
app.use("/auth", auth);
app.use("/announcements", announcements);
const openApiDocument = generateOpenApiDocument();
app.get("/api-docs/openapi.json", (_req, res) => res.json(openApiDocument));
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(openApiDocument));

app.use((_req, res) => {
  res.status(404).json({ error: "Not found" });
});

const handleError: ErrorRequestHandler = (error: unknown, _req, res, next) => {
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

  console.error(error);
  res.status(500).json({ error: "Internal server error" });
};

app.use(handleError);

export default app;
