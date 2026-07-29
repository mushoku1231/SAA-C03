import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Node environment: everything under test is pure logic or Express-side
    // code. No component tests yet, so jsdom would only slow things down.
    environment: "node",
    include: ["test/**/*.test.ts"],
    // server.ts starts a listener at import time, so tests import the shared
    // modules rather than the server itself.
    globals: false,
  },
});
