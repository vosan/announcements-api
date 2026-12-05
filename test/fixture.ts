import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach } from "vitest";

export const testSecret = "local-test-secret-for-announcements-api-only";

export function apiFixture() {
  const prefix = `test_${randomUUID().slice(0, 12)}`;
  let baseUrl: string;
  let server: Server | undefined;
  let createApp: typeof import("../src/app.ts").createApp;
  let prisma: typeof import("../prisma/client.ts").default;

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    assert.ok(url, "Set TEST_DATABASE_URL to a migrated PostgreSQL test database");
    process.env.DATABASE_URL = url;
    process.env.JWT_SECRET = testSecret;

    ({ createApp } = await import("../src/app.ts"));
    ({ default: prisma } = await import("../prisma/client.ts"));
  });

  beforeEach(async () => {
    server = createApp().listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address === "object");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server!.close((error) => error ? reject(error) : resolve());
      });
    }
  });

  afterAll(async () => {
    if (prisma) {
      try {
        const user = { username: { startsWith: prefix } };
        await prisma.announcement.deleteMany({ where: { user } });
        await prisma.user.deleteMany({ where: user });
      } finally {
        await prisma.$disconnect();
      }
    }
  });

  async function request(
    path: string, method = "GET", body?: unknown, token?: string, additionalHeaders?: Record<string, string>,
  ) {
    const headers = new Headers(additionalHeaders);
    const isForm = body instanceof FormData;
    if (body !== undefined && !isForm && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (token) headers.set("Authorization", `Bearer ${token}`);
    const response = await fetch(baseUrl + path, {
      method,
      headers,
      body: isForm ? body : JSON.stringify(body),
    });
    const text = await response.text();
    const data = response.headers.get("content-type")?.includes("application/json")
      ? JSON.parse(text)
      : undefined;
    return { status: response.status, headers: response.headers, text, data };
  }

  function credentials(label: string) {
    const username = `${prefix}_${label}`;
    return { username, email: `${username}@example.test`, name: "Test User", password: "test-password" };
  }

  async function register(label: string) {
    const response = await request("/auth/register", "POST", credentials(label));
    assert.equal(response.status, 201, response.text);
    return response.data;
  }

  return { request, register, credentials, prefix, database: () => prisma };
}
