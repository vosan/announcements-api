import { Router } from "express";
import { create, get, list, remove, update } from "../controllers/announcements.controller.ts";
import { authenticate } from "../middleware/authenticate.ts";
import { validateBody, validateParams, validateQuery } from "../middleware/validate.ts";
import {
  announcementBody,
  announcementParams,
  announcementPatch,
  announcementQuery,
} from "../validators/announcements.validator.ts";

const announcements = Router();
const validateId = validateParams(announcementParams);

announcements.get("/", validateQuery(announcementQuery), list);
announcements.get("/:id", validateId, get);
announcements.post("/", authenticate, validateBody(announcementBody), create);
announcements.patch("/:id", authenticate, validateId, validateBody(announcementPatch), update);
announcements.delete("/:id", authenticate, validateId, remove);

export default announcements;
