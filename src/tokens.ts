import "dotenv/config";
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import createError from "http-errors";

type TokenKind = "access" | "refresh";

const secret = process.env.JWT_SECRET;
if (!secret) throw new Error("Set JWT_SECRET before starting the API");

export function issueTokens(userId: number) {
  const subject = String(userId);
  const accessToken = jwt.sign({ kind: "access" }, secret!, {
    subject,
    expiresIn: "15m",
    jwtid: randomUUID(),
  });
  const refreshToken = jwt.sign({ kind: "refresh" }, secret!, {
    subject,
    expiresIn: "7d",
    jwtid: randomUUID(),
  });
  return { accessToken, refreshToken };
}

export function readToken(token: string, kind: TokenKind) {
  try {
    const claims = jwt.verify(token, secret!, { algorithms: ["HS256"] });
    if (typeof claims === "object" && claims.kind === kind) {
      const sub = Number(claims.sub);
      if (Number.isSafeInteger(sub) && sub > 0) return { sub };
    }
  } catch {
    throw createError(401, "Invalid or expired token");
  }

  throw createError(401, "Invalid or expired token");
}
