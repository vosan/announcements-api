import assert from "node:assert/strict";
import { test } from "node:test";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { apiFixture, testSecret } from "./fixture.ts";

const { request, register, credentials, database } = apiFixture();

test("register validates input, hashes the password and issues both tokens", async () => {
  const input = credentials("register");
  for (const [field, value] of [
    ["username", "ab"],
    ["username", "a".repeat(31)],
    ["email", "invalid"],
    ["password", "short"],
    ["name", "A"],
  ]) {
    const invalid = await request("/auth/register", "POST", { ...input, [field]: value });
    assert.equal(invalid.status, 400);
    assert.deepEqual(invalid.data.details.body[0].path, [field]);
  }

  const { user, accessToken, refreshToken } = await register("register");
  const { password, ...profile } = input;
  assert.deepEqual(user, { ...profile, id: user.id });

  const row = await database().user.findUniqueOrThrow({ where: { id: user.id } });
  assert.notEqual(row.password, password);
  assert.ok(await bcrypt.compare(password, row.password));
  const stored = await database().refreshToken.findUniqueOrThrow({ where: { userId: user.id } });
  assert.equal(stored.token, refreshToken);

  for (const [token, lifetime] of [[accessToken, 900], [refreshToken, 604800]] as const) {
    const claims = jwt.verify(token, testSecret);
    assert.ok(typeof claims === "object" && claims.iat && claims.exp);
    assert.equal(claims.exp - claims.iat, lifetime);
    assert.equal(claims.sub, String(user.id));
  }

  for (const duplicate of [
    { ...input, email: credentials("extra").email },
    { ...input, username: credentials("extra").username },
  ]) {
    const conflict = await request("/auth/register", "POST", duplicate);
    assert.equal(conflict.status, 409);
    assert.deepEqual(conflict.data, { error: "Username or email already taken" });
  }
});

test("simultaneous registrations with the same credentials yield one conflict", async () => {
  const input = credentials("race");
  const responses = await Promise.all([
    request("/auth/register", "POST", input),
    request("/auth/register", "POST", input),
  ]);
  assert.deepEqual(responses.map(({ status }) => status).sort(), [201, 409]);
  assert.equal(responses.find(({ status }) => status === 409)?.data.error, "Username or email already taken");
});

test("login replaces the old refresh token and uses one invalid-credentials response", async () => {
  const account = await register("login");
  const { username, password } = credentials("login");
  for (const input of [
    { username, password: "wrong" },
    { username, password: "" },
    { username: "missing", password },
    { username: "", password },
  ]) {
    const invalid = await request("/auth/login", "POST", input);
    assert.equal(invalid.status, 401);
    assert.deepEqual(invalid.data, { error: "Invalid credentials" });
  }

  const result = await request("/auth/login", "POST", { username, password });
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.user, account.user);
  assert.notEqual(result.data.accessToken, account.accessToken);
  assert.notEqual(result.data.refreshToken, account.refreshToken);
  assert.equal((await request("/auth/refresh", "POST", { refreshToken: account.refreshToken })).status, 401);
  assert.equal((await request("/auth/refresh", "POST", { refreshToken: result.data.refreshToken })).status, 200);
});

test("login checks the full password when it exceeds bcrypt's input limit", async () => {
  const input = credentials("long");
  const prefix = "ї".repeat(36);
  const password = prefix + "-correct";
  const created = await request("/auth/register", "POST", { ...input, password });
  assert.equal(created.status, 201);
  const { id } = created.data.user;
  const saved = await database().user.findUniqueOrThrow({ where: { id } });
  assert.match(saved.password, /^\$2[ab]\$/);
  assert.equal(saved.passwordPrehashed, true);

  const { username } = input;
  assert.equal((await request("/auth/login", "POST", { username, password })).status, 200);
  for (const wrong of [prefix, prefix + "-wrong"]) {
    const rejected = await request("/auth/login", "POST", { username, password: wrong });
    assert.equal(rejected.status, 401);
    assert.deepEqual(rejected.data, { error: "Invalid credentials" });
  }
});

test("refresh replaces the database record once, even when requests arrive together", async () => {
  const { accessToken, refreshToken, user } = await register("refresh");
  const previous = await database().refreshToken.findUniqueOrThrow({ where: { token: refreshToken } });
  const expired = jwt.sign({ kind: "refresh" }, testSecret, {
    subject: String(user.id),
    expiresIn: -1,
  });
  for (const invalid of [accessToken, expired, "bad-token", ""]) {
    assert.equal((await request("/auth/refresh", "POST", { refreshToken: invalid })).status, 401);
  }

  const results = await Promise.all([
    request("/auth/refresh", "POST", { refreshToken }),
    request("/auth/refresh", "POST", { refreshToken }),
  ]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [200, 401]);
  const success = results.find(({ status }) => status === 200)!.data;
  assert.deepEqual(Object.keys(success).sort(), ["accessToken", "refreshToken"]);
  assert.notEqual(success.accessToken, accessToken);
  assert.notEqual(success.refreshToken, refreshToken);
  assert.equal(await database().refreshToken.findUnique({ where: { id: previous.id } }), null);
  const replacement = await database().refreshToken.findUniqueOrThrow({ where: { token: success.refreshToken } });
  assert.equal(replacement.userId, user.id);
  assert.equal((await request("/auth/refresh", "POST", { refreshToken })).status, 401);
  assert.equal((await request("/auth/me", "GET", undefined, success.accessToken)).status, 200);
});

test("me requires a valid access token and logout revokes the refresh token", async () => {
  const { accessToken, refreshToken, user } = await register("logout");
  const expired = jwt.sign({ kind: "access" }, testSecret, {
    subject: String(user.id),
    expiresIn: -1,
  });

  for (const token of [undefined, refreshToken, expired, "bad-token"]) {
    assert.equal((await request("/auth/me", "GET", undefined, token)).status, 401);
  }
  const profile = await request("/auth/me", "GET", undefined, accessToken);
  assert.equal(profile.status, 200);
  const { createdAt, ...data } = profile.data;
  assert.ok(Number.isFinite(Date.parse(createdAt)));
  assert.deepEqual(data, user);

  assert.equal((await request("/auth/logout", "POST")).status, 401);
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await request("/auth/logout", "POST", undefined, accessToken);
    assert.equal(result.status, 204);
    assert.equal(result.text, "");
  }
  assert.equal((await request("/auth/refresh", "POST", { refreshToken })).status, 401);
});

test("logout revokes a refresh token even if a refresh is in progress", async () => {
  const { accessToken, refreshToken } = await register("logout_race");
  const [rotation, logout] = await Promise.all([
    request("/auth/refresh", "POST", { refreshToken }),
    request("/auth/logout", "POST", undefined, accessToken),
  ]);

  assert.equal(logout.status, 204);
  assert.ok([200, 401].includes(rotation.status));
  const lastToken = rotation.status === 200 ? rotation.data.refreshToken : refreshToken;
  const stale = await request("/auth/refresh", "POST", { refreshToken: lastToken });
  assert.equal(stale.status, 401);
});
