import assert from "node:assert/strict";
import { afterAll, beforeAll, test, vi } from "vitest";
import { apiFixture } from "./fixture.ts";

const allowedOrigin = "http://localhost:5173";
beforeAll(() => { vi.stubEnv("ALLOWED_ORIGINS", allowedOrigin + ", https://client.example.test"); });
afterAll(() => { vi.unstubAllEnvs(); });
const { request } = apiFixture();

test("Helmet headers are present and CORS enforces the origin allowlist", async () => {
  const requestFrom = (origin: string) => request("/announcements", "GET", undefined, undefined, { origin });
  const allowed = await requestFrom(allowedOrigin);
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get("access-control-allow-origin"), allowedOrigin);
  assert.equal(allowed.headers.get("x-content-type-options"), "nosniff");
  assert.match(allowed.headers.get("content-security-policy") ?? "", /script-src 'self'/);

  const preflight = await request("/announcements", "OPTIONS", undefined, undefined, {
    origin: "https://client.example.test",
    "access-control-request-method": "POST",
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "https://client.example.test");

  const denied = await requestFrom("https://denied.example.test");
  assert.equal(denied.status, 403);
  assert.deepEqual(denied.data, { error: "Origin not allowed" });
  assert.equal(denied.headers.get("access-control-allow-origin"), null);
  assert.equal((await request("/announcements")).status, 200);
});

test("auth endpoints share a ten-request limit while other routes stay accessible", async () => {
  for (let attempt = 0; attempt < 5; attempt++) {
    assert.equal((await request("/auth/login", "POST", {})).status, 400);
    assert.equal((await request("/auth/me")).status, 401);
  }

  const limited = await request("/auth/register", "POST", {});
  assert.equal(limited.status, 429);
  assert.deepEqual(limited.data, { error: "Too many requests, please try again later" });
  const retryAfter = Number(limited.headers.get("retry-after"));
  assert.ok(retryAfter > 0 && retryAfter <= 900);
  assert.equal((await request("/announcements")).status, 200);
});
