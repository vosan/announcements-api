import assert from "node:assert/strict";
import { access, readdir, readFile } from "node:fs/promises";
import { v2 as cloudinary } from "cloudinary";
import type { UploadApiResponse } from "cloudinary";
import { afterEach, beforeEach, test, vi } from "vitest";
import { apiFixture } from "./fixture.ts";

const { request, register, database } = apiFixture();
const uploads = new URL("../uploads/", import.meta.url);
const image = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uQAAAAASUVORK5CYII=",
  "base64",
);
const fields = {
  title: "Mountain bike",
  description: "A bike in excellent condition",
  price: "100.5",
  category: "sale",
};

function form(values: Record<string, string>, photo?: Blob) {
  const body = new FormData();
  for (const [key, value] of Object.entries(values)) body.set(key, value);
  if (photo) body.set("photo", photo, "photo.png");
  return body;
}

function photoResult(name: string) {
  return {
    public_id: "announcements/" + name,
    secure_url: "https://res.cloudinary.com/test/image/upload/announcements/" + name + ".png",
  } as UploadApiResponse;
}

beforeEach(() => {
  vi.stubEnv("CLOUDINARY_CLOUD_NAME", "test");
  vi.stubEnv("CLOUDINARY_API_KEY", "test");
  vi.stubEnv("CLOUDINARY_API_SECRET", "test");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

test("multipart create and photo-only PATCH store a URL and delete staged files", async () => {
  const { accessToken } = await register("photo");
  const stagedPaths: string[] = [];
  const first = photoResult("first");
  const second = photoResult("second");
  const upload = vi.spyOn(cloudinary.uploader, "upload").mockImplementation(async (path) => {
    assert.ok(path.startsWith(decodeURIComponent(uploads.pathname)));
    assert.deepEqual(await readFile(path), image);
    stagedPaths.push(path);
    return stagedPaths.length === 1 ? first : second;
  });
  const photo = new Blob([image], { type: "image/png" });

  const textOnly = await request("/announcements", "POST", form(fields), accessToken);
  assert.equal(textOnly.status, 201);
  assert.equal(textOnly.data.imageUrl, null);
  assert.equal(upload.mock.calls.length, 0);

  const created = await request("/announcements", "POST", form(fields, photo), accessToken);
  assert.equal(created.status, 201, created.text);
  assert.equal(created.data.price, 100.5);
  assert.equal(created.data.imageUrl, first.secure_url);
  await assert.rejects(access(stagedPaths[0]), { code: "ENOENT" });

  const path = "/announcements/" + created.data.id;
  const replaced = await request(path, "PATCH", form({}, photo), accessToken);
  assert.equal(replaced.status, 200, replaced.text);
  assert.equal(replaced.data.imageUrl, second.secure_url);
  await assert.rejects(access(stagedPaths[1]), { code: "ENOENT" });

  const edited = await request(path, "PATCH", form({ price: "85" }), accessToken);
  assert.equal(edited.status, 200);
  assert.equal(edited.data.price, 85);
  assert.equal(edited.data.imageUrl, second.secure_url);
  const stored = await database().announcement.findUniqueOrThrow({ where: { id: created.data.id } });
  assert.equal(stored.imageUrl, second.secure_url);
  assert.equal(upload.mock.calls.length, 2);
});

test("rejected uploads leave no temporary files and preserve the announcement", async () => {
  const owner = await register("upload_owner");
  const other = await register("upload_other");
  const created = await request("/announcements", "POST", form(fields), owner.accessToken);
  assert.equal(created.status, 201);
  const path = "/announcements/" + created.data.id;

  const photo = new Blob([image], { type: "image/png" });
  const upload = vi.spyOn(cloudinary.uploader, "upload").mockRejectedValue(new Error("Service unavailable"));
  const filesBefore = await readdir(uploads).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return [];
  });

  const malformed = await request(path, "PATCH", "missing-boundary", owner.accessToken, {
    "content-type": "multipart/form-data",
  });
  assert.equal(malformed.status, 400);
  assert.deepEqual(malformed.data, { error: "Invalid multipart form data" });

  const invalid = await request(path, "PATCH", form({ price: "invalid" }, photo), owner.accessToken);
  assert.equal(invalid.status, 400);
  const forbidden = await request(path, "PATCH", form({}, photo), other.accessToken);
  assert.equal(forbidden.status, 403);
  const wrongType = new Blob(["plain text"], { type: "text/plain" });
  assert.equal((await request(path, "PATCH", form({}, wrongType), owner.accessToken)).status, 415);
  const tooLarge = new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: "image/png" });
  assert.equal((await request(path, "PATCH", form({}, tooLarge), owner.accessToken)).status, 413);
  assert.equal(upload.mock.calls.length, 0);

  const failure = await request(path, "PATCH", form({}, photo), owner.accessToken);
  assert.equal(failure.status, 502);
  assert.equal(upload.mock.calls.length, 1);
  await assert.rejects(access(upload.mock.calls[0][0]), { code: "ENOENT" });
  assert.deepEqual((await readdir(uploads)).sort(), filesBefore.sort());
  assert.deepEqual((await request(path)).data, created.data);
});
