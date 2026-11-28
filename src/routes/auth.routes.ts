import { Router } from "express";
import { login, logout, me, refresh, register } from "../controllers/auth.controller.ts";
import { authenticate } from "../middleware/authenticate.ts";
import { validateBody } from "../middleware/validate.ts";
import { loginBody, refreshBody, registerBody } from "../validators/auth.validator.ts";

const auth = Router();

auth.post("/register", validateBody(registerBody), register);
auth.post("/login", validateBody(loginBody), login);
auth.post("/refresh", validateBody(refreshBody), refresh);
auth.post("/logout", authenticate, logout);
auth.get("/me", authenticate, me);

export default auth;
