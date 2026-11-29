import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.js"],
    environment: "node",
    env: {
      NODE_ENV: "test",
      JWT_SECRET: "test-only-not-a-secret",
      LOG_FORMAT: "pretty",
    },
  },
});
