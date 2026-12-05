import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    fileParallelism: false,
    env: { LOG_LEVEL: process.env.LOG_LEVEL ?? "silent" },
  },
});
