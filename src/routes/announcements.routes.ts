import { Router } from "express";
import { create, get, list, remove, update } from "../controllers/announcements.controller.ts";
import { authenticate } from "../middleware/authenticate.ts";
import { receivePhoto, removeTemporaryPhoto } from "../middleware/upload.ts";
import { validateBody, validateParams, validateQuery } from "../middleware/validate.ts";
import {
  announcementBody,
  announcementParams,
  announcementPatch,
  announcementQuery,
} from "../validators/announcements.validator.ts";

const announcements = Router();
const validateId = validateParams(announcementParams);
const validatePatch = validateBody(announcementPatch, removeTemporaryPhoto);
const validatePatchWithPhoto = validateBody(announcementBody.partial(), removeTemporaryPhoto);

announcements.get("/", validateQuery(announcementQuery), list);
announcements.get("/:id", validateId, get);
announcements.post("/", authenticate, receivePhoto, validateBody(announcementBody, removeTemporaryPhoto), create);
announcements.patch(
  "/:id",
  authenticate,
  validateId,
  receivePhoto,
  (req, res, next) => (req.file ? validatePatchWithPhoto : validatePatch)(req, res, next),
  update,
);
announcements.delete("/:id", authenticate, validateId, remove);

export default announcements;
