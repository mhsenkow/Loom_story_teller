import { defineConfig } from "vitest/config";
import path from "path";

/** Fast Node project — pure lib tests (default `npm run test:run`). */
export default defineConfig({
  test: {
    globals: false,
    environment: "node",
    include: ["src/**/*.test.ts", "mcp/src/**/*.test.ts", "workers/**/*.test.ts"],
    // DOM tests run under vitest.dom.config.ts (jsdom + storage harness).
    exclude: ["**/node_modules/**", "**/dist/**", "src/**/*.dom.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "text-summary"],
      include: ["src/lib/**/*.ts", "workers/**/*.ts"],
      exclude: ["src/lib/**/*.test.ts", "**/*.d.ts"],
      thresholds: {
        lines: 60,
        functions: 60,
        statements: 60,
        branches: 60,
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // Worker modules import the runtime's DurableObject base; Node tests get a stand-in.
      "cloudflare:workers": path.resolve(__dirname, "./workers/__tests__/shims/cloudflareWorkers.ts"),
    },
  },
});
