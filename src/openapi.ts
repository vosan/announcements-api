import {
  extendZodWithOpenApi,
  OpenApiGeneratorV3,
  OpenAPIRegistry,
} from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { loginBody, refreshBody, registerBody } from "./validators/auth.validator.ts";
import {
  announcementBody,
  announcementParams,
  announcementPatch,
  announcementQuery,
} from "./validators/announcements.validator.ts";

extendZodWithOpenApi(z);

const registry = new OpenAPIRegistry();

registry.registerComponent("securitySchemes", "bearerAuth", {
  type: "http",
  scheme: "bearer",
  bearerFormat: "JWT",
});

const security = [{ bearerAuth: [] }];
const auth = ["Auth"];
const announcements = ["Announcements"];

const user = registry.register("User", z.object({
  id: z.int(),
  username: z.string(),
  email: z.email(),
  name: z.string(),
}));
const tokens = registry.register("Tokens", z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
}));
const authResult = registry.register("AuthResult", tokens.extend({ user }));
const profile = registry.register("Profile", user.extend({ createdAt: z.iso.datetime() }));

const announcement = registry.register("Announcement", announcementBody.extend({
  id: z.int(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  user,
}));
const announcementList = registry.register("AnnouncementList", z.object({
  data: z.array(announcement),
  pagination: z.object({
    total: z.int(),
    page: z.int(),
    totalPages: z.int(),
    perPage: z.literal(10),
  }),
}));

const error = registry.register("Error", z.object({ error: z.string() }));
const validationError = registry.register("ValidationError", error.extend({
  details: z.record(z.string(), z.array(z.object({
    path: z.array(z.union([z.string(), z.number()])),
    message: z.string(),
  }))),
}));

function json(schema: z.ZodType) {
  return { "application/json": { schema } };
}

function body(schema: z.ZodType) {
  return { required: true, content: json(schema) };
}

function response(description: string, schema: z.ZodType) {
  return { description, content: json(schema) };
}

const badRequest = response("Validation failed", validationError);
const unauthorized = response("Missing or invalid credentials", error);
const notFound = response("Resource not found", error);
const forbidden = response("Access denied", error);

registry.registerPath({
  method: "post",
  path: "/auth/register",
  tags: auth,
  summary: "Register a user",
  request: { body: body(registerBody) },
  responses: {
    201: response("User registered", authResult),
    400: badRequest,
    409: response("Username or email already taken", error),
  },
});

registry.registerPath({
  method: "post",
  path: "/auth/login",
  tags: auth,
  summary: "Sign in and replace the previous refresh token",
  request: { body: body(loginBody) },
  responses: {
    200: response("Signed in", authResult),
    400: badRequest,
    401: unauthorized,
  },
});

registry.registerPath({
  method: "post",
  path: "/auth/refresh",
  tags: auth,
  summary: "Exchange a refresh token for a new token pair",
  request: { body: body(refreshBody) },
  responses: {
    200: response("Tokens refreshed", tokens),
    400: badRequest,
    401: unauthorized,
  },
});

registry.registerPath({
  method: "post",
  path: "/auth/logout",
  tags: auth,
  security,
  summary: "Revoke the current user's refresh token",
  responses: {
    204: { description: "Signed out" },
    401: unauthorized,
  },
});

registry.registerPath({
  method: "get",
  path: "/auth/me",
  tags: auth,
  security,
  summary: "Get the current user's profile",
  responses: {
    200: response("User profile", profile),
    401: unauthorized,
    404: notFound,
  },
});

registry.registerPath({
  method: "get",
  path: "/announcements",
  tags: announcements,
  summary: "List announcements, 10 per page",
  description: "Search matches part of the title and ignores case.",
  request: { query: announcementQuery },
  responses: {
    200: response("Announcements and pagination", announcementList),
    400: badRequest,
  },
});

registry.registerPath({
  method: "get",
  path: "/announcements/{id}",
  tags: announcements,
  summary: "Get an announcement",
  request: { params: announcementParams },
  responses: {
    200: response("Announcement with author", announcement),
    400: badRequest,
    404: notFound,
  },
});

registry.registerPath({
  method: "post",
  path: "/announcements",
  tags: announcements,
  security,
  summary: "Create an announcement",
  request: { body: body(announcementBody) },
  responses: {
    201: response("Announcement created", announcement),
    400: badRequest,
    401: unauthorized,
  },
});

registry.registerPath({
  method: "patch",
  path: "/announcements/{id}",
  tags: announcements,
  security,
  summary: "Update one or more fields on your announcement",
  request: {
    params: announcementParams,
    body: body(announcementPatch.meta({ minProperties: 1 })),
  },
  responses: {
    200: response("Announcement updated", announcement),
    400: badRequest,
    401: unauthorized,
    403: forbidden,
    404: notFound,
  },
});

registry.registerPath({
  method: "delete",
  path: "/announcements/{id}",
  tags: announcements,
  security,
  summary: "Delete your announcement",
  request: { params: announcementParams },
  responses: {
    204: { description: "Announcement deleted" },
    400: badRequest,
    401: unauthorized,
    403: forbidden,
    404: notFound,
  },
});

export function generateOpenApiDocument() {
  const generator = new OpenApiGeneratorV3(registry.definitions);
  return generator.generateDocument({
    openapi: "3.0.0",
    info: { title: "Announcements API", version: "1.0.0" },
  });
}
