import type { Request, Response } from "express";
import createError from "http-errors";
import prisma from "../../prisma/client.ts";
import type { Prisma } from "../../generated/prisma/client.ts";
import { removeTemporaryPhoto, saveWithPhoto } from "../middleware/upload.ts";
import { publicUser } from "../user-fields.ts";
import type {
  AnnouncementInput,
  AnnouncementParams,
  AnnouncementPatch,
  AnnouncementQuery,
} from "../validators/announcements.validator.ts";

const withAuthor = {
  include: { user: { select: publicUser } },
  omit: { userId: true },
} as const;

async function requireOwner(id: number, userId: number) {
  const announcement = await prisma.announcement.findUniqueOrThrow({
    where: { id },
    select: { userId: true },
  });
  if (announcement.userId !== userId) throw createError(403, "Access denied");
}

export async function list(_req: Request, res: Response) {
  const { page, search, sort }: AnnouncementQuery = res.locals.query;
  const perPage = 10;
  const order = sort === "oldest" ? "asc" : "desc";
  const where: Prisma.AnnouncementWhereInput = search
    ? { title: { contains: search.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" } }
    : {};

  const result = await prisma.$transaction(async (tx) => {
    const total = await tx.announcement.count({ where });
    const totalPages = Math.ceil(total / perPage);
    const data = page > totalPages
      ? []
      : await tx.announcement.findMany({
          ...withAuthor,
          where,
          orderBy: [{ createdAt: order }, { id: order }],
          skip: (page - 1) * perPage,
          take: perPage,
        });

    return { data, pagination: { total, page, totalPages, perPage } };
  }, { isolationLevel: "RepeatableRead" });

  res.json(result);
}

export async function get(_req: Request, res: Response) {
  const { id }: AnnouncementParams = res.locals.params;
  const announcement = await prisma.announcement.findUnique({ where: { id }, ...withAuthor });
  if (!announcement) throw createError(404, "Announcement not found");

  res.json(announcement);
}

export async function create(req: Request, res: Response) {
  const body: AnnouncementInput = res.locals.body;
  const announcement = await saveWithPhoto(req, (imageUrl) => prisma.announcement.create({
    data: { ...body, userId: req.user!.sub, ...(imageUrl && { imageUrl }) },
    ...withAuthor,
  }));

  const event = { announcementId: announcement.id, userId: req.user!.sub };
  req.log.info(event, "Announcement created");
  if (req.file) req.log.info(event, "Announcement photo uploaded");
  res.status(201).json(announcement);
}

export async function update(req: Request, res: Response) {
  const { id }: AnnouncementParams = res.locals.params;
  const body: AnnouncementPatch = res.locals.body;
  const userId = req.user!.sub;
  try {
    await requireOwner(id, userId);
  } catch (error) {
    await removeTemporaryPhoto(req);
    throw error;
  }

  const announcement = await saveWithPhoto(req, (imageUrl) => prisma.announcement.update({
    where: { id, userId },
    data: { ...body, ...(imageUrl && { imageUrl }) },
    ...withAuthor,
  }));

  if (req.file) req.log.info({ announcementId: id, userId }, "Announcement photo uploaded");
  res.json(announcement);
}

export async function remove(req: Request, res: Response) {
  const { id }: AnnouncementParams = res.locals.params;
  const userId = req.user!.sub;
  await requireOwner(id, userId);

  await prisma.announcement.delete({ where: { id, userId } });
  res.status(204).end();
}
