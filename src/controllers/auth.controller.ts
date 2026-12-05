import { createHash } from "node:crypto";
import bcrypt from "bcrypt";
import type { Request, Response } from "express";
import createError from "http-errors";
import type { Prisma } from "../../generated/prisma/client.ts";
import prisma from "../../prisma/client.ts";
import { issueTokens, readToken } from "../tokens.ts";
import { publicUser } from "../user-fields.ts";
import type { LoginInput, RefreshInput, RegisterInput } from "../validators/auth.validator.ts";

function bcryptInput(password: string, prehashed: boolean) {
  return prehashed ? createHash("sha384").update(password).digest("base64") : password;
}

function withRefreshLock<T>(userId: number, change: (tx: Prisma.TransactionClient) => Promise<T>) {
  return prisma.$transaction(async (tx) => {
    // Lock the user row before changing its refresh token.
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR NO KEY UPDATE`;
    return change(tx);
  }, { isolationLevel: "ReadCommitted" });
}

export async function register(req: Request, res: Response) {
  const { username, email, password, name }: RegisterInput = res.locals.body;
  const conflict = "Username or email already taken";
  const existing = await prisma.user.findFirst({
    where: { OR: [{ username }, { email }] },
    select: { id: true },
  });
  if (existing) throw createError(409, conflict);

  const passwordPrehashed = Buffer.byteLength(password) >= 72;
  const hash = await bcrypt.hash(bcryptInput(password, passwordPrehashed), 12);
  const result = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: { username, email, name, password: hash, passwordPrehashed },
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

  req.log.info({ userId: result.user.id }, "User registered");
  res.status(201).json(result);
}

export async function login(req: Request, res: Response) {
  const { username, password }: LoginInput = res.locals.body;
  const record = await prisma.user.findUnique({
    where: { username },
    select: { ...publicUser, password: true, passwordPrehashed: true },
  });
  if (!record) throw createError(401, "Invalid credentials");

  const { password: hash, passwordPrehashed, ...user } = record;
  if (!await bcrypt.compare(bcryptInput(password, passwordPrehashed), hash)) {
    throw createError(401, "Invalid credentials");
  }

  const tokens = issueTokens(user.id);
  await withRefreshLock(user.id, (tx) => tx.refreshToken.upsert({
    where: { userId: user.id },
    create: { userId: user.id, token: tokens.refreshToken },
    update: { token: tokens.refreshToken },
  }));
  req.log.info({ userId: user.id }, "User signed in");
  res.json({ user, ...tokens });
}

export async function refresh(_req: Request, res: Response) {
  const { refreshToken }: RefreshInput = res.locals.body;
  const { sub: userId } = readToken(refreshToken, "refresh");
  const tokens = issueTokens(userId);

  await withRefreshLock(userId, async (tx) => {
    const { count } = await tx.refreshToken.deleteMany({ where: { userId, token: refreshToken } });
    if (count === 0) throw createError(401, "Invalid or expired token");

    await tx.refreshToken.create({
      data: { userId, token: tokens.refreshToken },
    });
  });

  res.json(tokens);
}

export async function logout(req: Request, res: Response) {
  const userId = req.user!.sub;
  await withRefreshLock(userId, (tx) => tx.refreshToken.deleteMany({ where: { userId } }));
  res.status(204).end();
}

export async function me(req: Request, res: Response) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: req.user!.sub },
    select: { ...publicUser, createdAt: true },
  });
  res.json(user);
}
