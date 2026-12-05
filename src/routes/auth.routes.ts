import { json, Router } from "express";
import { rateLimit } from "express-rate-limit";
import { login, logout, me, refresh, register } from "../controllers/auth.controller.ts";
import { authenticate } from "../middleware/authenticate.ts";
import { validateBody } from "../middleware/validate.ts";
import { loginBody, refreshBody, registerBody } from "../validators/auth.validator.ts";

export function createAuthRouter() {
  const auth = Router();
  auth.use(rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many requests, please try again later" },
  }));

  auth.use(json());
  auth.post("/register", validateBody(registerBody), register);
  auth.post("/login", validateBody(loginBody), login);
  auth.post("/refresh", validateBody(refreshBody), refresh);
  auth.post("/logout", authenticate, logout);
  auth.get("/me", authenticate, me);
  return auth;
}
