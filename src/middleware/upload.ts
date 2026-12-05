import { mkdir, unlink } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { v2 as cloudinary } from "cloudinary";
import type { UploadApiOptions } from "cloudinary";
import type { Request, RequestHandler } from "express";
import createError from "http-errors";
import multer from "multer";

const uploadDirectory = fileURLToPath(new URL("../../uploads/", import.meta.url));
const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const malformedMultipartErrors = new Set([
  "Multipart: Boundary not found",
  "Malformed part header",
  "Unexpected end of form",
]);

const receiveFile = multer({
  storage: multer.diskStorage({
    destination(_req, _file, callback) {
      mkdir(uploadDirectory, { recursive: true }).then(
        () => callback(null, uploadDirectory),
        (error: Error) => callback(error, uploadDirectory),
      );
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024, fields: 4, files: 1, fieldSize: 64 * 1024 },
  fileFilter(_req, file, callback) {
    if (!allowedTypes.has(file.mimetype)) {
      callback(createError(415, "Photo must be JPEG, PNG, WebP or GIF"));
      return;
    }
    callback(null, true);
  },
}).single("photo");

export const receivePhoto: RequestHandler = async (req, res, next) => {
  if (req.is("multipart/form-data")) {
    await new Promise<void>((resolve, reject) => {
      receiveFile(req, res, (error: unknown) => {
        if (error instanceof Error && malformedMultipartErrors.has(error.message)) {
          reject(createError(400, "Invalid multipart form data"));
          return;
        }
        if (error) reject(error);
        else resolve();
      });
    });
    const price = req.body.price;
    if (typeof price === "string" && price.trim()) req.body.price = Number(price);
  }
  next();
};

export async function removeTemporaryPhoto(req: Request) {
  if (!req.file) return;
  await unlink(req.file.path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") req.log.error({ code: error.code }, "Could not remove temporary photo");
  });
}

async function uploadPhoto(req: Request, path: string, options: UploadApiOptions) {
  try {
    return await cloudinary.uploader.upload(path, {
      ...options,
      folder: "announcements",
      allowed_formats: ["jpg", "jpeg", "png", "webp", "gif"],
    });
  } catch {
    req.log.warn("Cloudinary photo upload failed");
    throw createError(502, "Photo upload failed", { expose: true });
  }
}

export async function saveWithPhoto<T>(req: Request, save: (imageUrl?: string) => Promise<T>) {
  if (!req.file) return save();

  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
  const credentials = {
    cloud_name: CLOUDINARY_CLOUD_NAME ?? "",
    api_key: CLOUDINARY_API_KEY ?? "",
    api_secret: CLOUDINARY_API_SECRET ?? "",
  };

  const options = { ...credentials, resource_type: "image" as const, timeout: 15_000 };
  let photo;
  try {
    if (Object.values(credentials).some((value) => !value)) {
      throw createError(503, "Photo uploads are unavailable", { expose: true });
    }
    photo = await uploadPhoto(req, req.file.path, options);
  } finally {
    await removeTemporaryPhoto(req);
  }

  try {
    return await save(photo.secure_url);
  } catch (error) {
    // The database rejected the write, so this upload has no announcement.
    await cloudinary.uploader.destroy(photo.public_id, options)
      .catch(() => req.log.warn({ photoId: photo.public_id }, "Could not remove unreferenced photo"));
    throw error;
  }
}
