import bcrypt from "bcrypt";
import type { Request, Response } from "express";
import createError from "http-errors";
import prisma from "../../prisma/client.ts";
import { issueTokens, readToken } from "../tokens.ts";
import { publicUser } from "../user-fields.ts";
import type { LoginInput, RefreshInput, RegisterInput } from "../validators/auth.validator.ts";

export async function register(_req: Request, res: Response) {
  const { username, email, password, name }: RegisterInput = res.locals.body;
  const conflict = "Username or email already taken";
  const existing = await prisma.user.findFirst({
    where: { OR: [{ username }, { email }] },
    select: { id: true },
  });
  if (existing) throw createError(409, conflict);

  const hash = await bcrypt.hash(password, 12);
  const result = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: { username, email, name, password: hash },
      select: publicUser,
    });
    const tokens = issueTokens(user.id);
    await tx.refreshToken.create({
      data: { userId: user.id, token: tokens.refreshToken },
    });
    return { user, ...tokens };
  }).catch((error: unknown) => {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      throw createError(409, conflict);
    }
    throw error;
  });

  res.status(201).json(result);
}

export async function login(_req: Request, res: Response) {
  const { username, password }: LoginInput = res.locals.body;
  const record = await prisma.user.findUnique({
    where: { username },
    select: { ...publicUser, password: true },
  });
  if (!record) throw createError(401, "Invalid credentials");

  const { password: hash, ...user } = record;
  if (!await bcrypt.compare(password, hash)) throw createError(401, "Invalid credentials");

  const tokens = issueTokens(user.id);
  await prisma.refreshToken.upsert({
    where: { userId: user.id },
    create: { userId: user.id, token: tokens.refreshToken },
    update: { token: tokens.refreshToken },
  });
  res.json({ user, ...tokens });
}

export async function refresh(_req: Request, res: Response) {
  const { refreshToken }: RefreshInput = res.locals.body;
  const { sub: userId } = readToken(refreshToken, "refresh");
  const tokens = issueTokens(userId);

  const { count } = await prisma.refreshToken.updateMany({
    where: { userId, token: refreshToken },
    data: { token: tokens.refreshToken },
  });
  if (count === 0) throw createError(401, "Invalid or expired token");

  res.json(tokens);
}

export async function logout(req: Request, res: Response) {
  await prisma.refreshToken.deleteMany({ where: { userId: req.user!.sub } });
  res.status(204).end();
}

export async function me(req: Request, res: Response) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: req.user!.sub },
    select: { ...publicUser, createdAt: true },
  });
  res.json(user);
}
