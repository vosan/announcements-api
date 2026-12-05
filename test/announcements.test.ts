import assert from "node:assert/strict";
import { test } from "vitest";
import { apiFixture } from "./fixture.ts";

const { request, register, prefix } = apiFixture();

const details = {
  title: "Mountain bike",
  description: "A bike in excellent condition",
  price: 100.5,
  category: "sale",
};

test("create and detail return the authenticated author and validate input", async () => {
  const owner = await register("author");
  const other = await register("other");
  assert.equal((await request("/announcements", "POST", details)).status, 401);

  for (const [field, value] of [
    ["title", "Bike"],
    ["title", "B".repeat(51)],
    ["description", "Short"],
    ["price", 0],
    ["price", "10"],
    ["category", "unknown"],
  ]) {
    const invalid = await request("/announcements", "POST", {
      ...details,
      [field]: value,
    }, owner.accessToken);
    assert.equal(invalid.status, 400);
    assert.deepEqual(invalid.data.details.body[0].path, [field]);
  }

  const created = await request("/announcements", "POST", {
    ...details,
    userId: other.user.id,
  }, owner.accessToken);
  assert.equal(created.status, 201);
  const { id, createdAt, updatedAt, ...data } = created.data;
  assert.deepEqual(data, { ...details, imageUrl: null, user: owner.user });
  assert.ok(Number.isFinite(Date.parse(createdAt)));
  assert.ok(Number.isFinite(Date.parse(updatedAt)));

  const fetched = await request("/announcements/" + id);
  assert.equal(fetched.status, 200);
  assert.deepEqual(fetched.data, created.data);
  assert.equal((await request("/announcements/2147483647")).status, 404);
  const invalidId = await request("/announcements/0");
  assert.equal(invalidId.status, 400);
  assert.deepEqual(invalidId.data.details.params[0].path, ["id"]);
});

test("only the author can update or delete an announcement", async () => {
  const owner = await register("owner");
  const other = await register("non_owner");
  const created = await request("/announcements", "POST", details, owner.accessToken);
  assert.equal(created.status, 201);
  const path = "/announcements/" + created.data.id;

  for (const [method, body] of [["PATCH", { price: 90 }], ["DELETE", undefined]] as const) {
    assert.equal((await request(path, method, body)).status, 401);
    const forbidden = await request(path, method, body, other.accessToken);
    assert.equal(forbidden.status, 403);
    assert.deepEqual(forbidden.data, { error: "Access denied" });
  }

  for (const body of [{}, { userId: other.user.id }, { price: "90" }]) {
    assert.equal((await request(path, "PATCH", body, owner.accessToken)).status, 400);
  }

  const updated = await request(path, "PATCH", { price: 90 }, owner.accessToken);
  assert.equal(updated.status, 200);
  assert.deepEqual(updated.data, { ...created.data, price: 90, updatedAt: updated.data.updatedAt });
  assert.ok(Date.parse(updated.data.updatedAt) > Date.parse(created.data.updatedAt));

  const deleted = await request(path, "DELETE", undefined, owner.accessToken);
  assert.equal(deleted.status, 204);
  assert.equal(deleted.text, "");
  assert.equal((await request(path)).status, 404);
  assert.equal((await request(path, "PATCH", { price: 90 }, owner.accessToken)).status, 404);
  assert.equal((await request(path, "DELETE", undefined, owner.accessToken)).status, 404);
});

test("list searches titles, sorts results and paginates matching rows", async () => {
  const { accessToken } = await register("listing");
  const search = prefix.replaceAll("_", "-");
  const ids: number[] = [];
  for (let i = 1; i <= 11; i++) {
    const created = await request("/announcements", "POST", {
      ...details,
      title: search + " Bike " + i,
    }, accessToken);
    assert.equal(created.status, 201);
    ids.push(created.data.id);
  }

  const unmatched = await request("/announcements", "POST", {
    ...details,
    title: "Велосипед",
    description: search + " is in the description only",
  }, accessToken);
  assert.equal(unmatched.status, 201);

  const path = "/announcements?search=" + search.toUpperCase();
  const unfiltered = await request("/announcements");
  const emptySearch = await request("/announcements?search=");
  assert.equal(unfiltered.status, 200);
  assert.equal(emptySearch.status, 200);
  assert.ok(unfiltered.data.pagination.total >= 12);
  assert.deepEqual(emptySearch.data, unfiltered.data);

  const newest = await request(path);
  assert.equal(newest.status, 200);
  assert.deepEqual(newest.data.pagination, { total: 11, page: 1, totalPages: 2, perPage: 10 });
  assert.deepEqual(newest.data.data.map(({ id }: { id: number }) => id), ids.slice(1).reverse());

  const oldest = await request(path + "&sort=oldest");
  assert.equal(oldest.status, 200);
  assert.deepEqual(oldest.data.data.map(({ id }: { id: number }) => id), ids.slice(0, 10));

  const secondPage = await request(path + "&page=2");
  assert.equal(secondPage.status, 200);
  assert.deepEqual(secondPage.data.pagination, { total: 11, page: 2, totalPages: 2, perPage: 10 });
  assert.equal(secondPage.data.data[0].id, ids[0]);
  assert.equal(secondPage.data.data.length, 1);
  assert.deepEqual((await request(path + "&page=999999999999")).data.data, []);
  assert.deepEqual((await request("/announcements?search=" + search + "%25")).data.data, []);
  const ukrainian = await request("/announcements?search=" + encodeURIComponent("ВЕЛОСИПЕД"));
  assert.ok(ukrainian.data.data.some(({ id }: { id: number }) => id === unmatched.data.id));

  for (const query of ["page=0", "page=1.5", "sort=recent"]) {
    const invalid = await request("/announcements?" + query);
    assert.equal(invalid.status, 400);
    assert.ok(invalid.data.details.query.length);
  }
});
