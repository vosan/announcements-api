import { z } from "zod";

export const category = z.enum(["sale", "service", "job", "other"]);

export const announcementBody = z.object({
  title: z.string().min(5).max(50),
  description: z.string().min(10),
  price: z.number().positive(),
  category,
});

export const announcementPatch = announcementBody.partial().refine(
  (body) => Object.keys(body).length > 0,
  "Provide at least one announcement field",
);

export const announcementParams = z.object({
  id: z.coerce.number().int().min(1).max(2_147_483_647),
});

export const announcementQuery = z.object({
  search: z.string().optional(),
  sort: z.enum(["newest", "oldest"]).default("newest"),
  page: z.coerce.number().int().positive().default(1),
});

export type AnnouncementInput = z.infer<typeof announcementBody>;
export type AnnouncementPatch = z.infer<typeof announcementPatch>;
export type AnnouncementParams = z.infer<typeof announcementParams>;
export type AnnouncementQuery = z.infer<typeof announcementQuery>;
