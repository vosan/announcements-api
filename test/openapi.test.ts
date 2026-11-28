import assert from "node:assert/strict";
import { test } from "node:test";
import { apiFixture } from "./fixture.ts";

const { request } = apiFixture();

test("Swagger serves the documentation and lists all ten routes", async () => {
  const ui = await request("/api-docs");
  assert.equal(ui.status, 200);
  assert.match(ui.text, /Swagger UI/);
  assert.match(ui.text, /swagger-ui-init\.js/);

  const spec = await request("/api-docs/openapi.json");
  assert.equal(spec.status, 200);
  const { paths, components } = spec.data;
  const routes = {
    "/auth/register": { post: 201 },
    "/auth/login": { post: 200 },
    "/auth/refresh": { post: 200 },
    "/auth/logout": { post: 204 },
    "/auth/me": { get: 200 },
    "/announcements": { get: 200, post: 201 },
    "/announcements/{id}": { get: 200, patch: 200, delete: 204 },
  };

  assert.deepEqual(Object.keys(paths).sort(), Object.keys(routes).sort());
  for (const [path, methods] of Object.entries(routes)) {
    assert.deepEqual(Object.keys(paths[path]).sort(), Object.keys(methods).sort());
    for (const [method, status] of Object.entries(methods)) {
      const operation = paths[path][method];
      assert.ok(operation.responses[status], path + " " + method);
      if (status === 204) assert.equal(operation.responses[status].content, undefined);
    }
  }

  assert.deepEqual(components.securitySchemes.bearerAuth, {
    type: "http",
    scheme: "bearer",
    bearerFormat: "JWT",
  });

  const protectedOperations = [
    paths["/auth/logout"].post,
    paths["/auth/me"].get,
    paths["/announcements"].post,
    paths["/announcements/{id}"].patch,
    paths["/announcements/{id}"].delete,
  ];
  for (const op of protectedOperations) assert.deepEqual(op.security, [{ bearerAuth: [] }]);
  assert.equal(paths["/announcements"].get.security, undefined);
  assert.equal(paths["/auth/refresh"].post.security, undefined);

  const listQuery = paths["/announcements"].get.parameters;
  assert.equal(listQuery.find(({ name }: { name: string }) => name === "page").schema.default, 1);
  assert.equal(listQuery.find(({ name }: { name: string }) => name === "sort").schema.default, "newest");
  const patchSchema = paths["/announcements/{id}"].patch.requestBody.content["application/json"].schema;
  assert.equal(patchSchema.minProperties, 1);
});
