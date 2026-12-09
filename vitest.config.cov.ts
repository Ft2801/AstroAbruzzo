import { defineConfig } from "vitest/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    include: [
      "src/**/*.test.ts",
      "src/**/*.test.tsx",
      "scripts/**/*.test.ts",
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "lcov", "json-summary"],
      include: [
        "src/lib/**/*.ts",
        "src/pages/api/**/*.ts",
        "src/pages/media/**/*.ts",
        "src/middleware.ts",
        "src/types/**/*.ts",
      ],
      exclude: [
        "src/**/*.test.ts",
        "src/**/__tests__/**",
        "src/env.d.ts",
        "src/types/index.ts",
        "src/types/articolo.ts",
        "src/types/evento.ts",
        "src/types/gruppo.ts",
        "src/types/immagine_inline.ts",
        "src/types/sessione.ts",
      ],
      reportsDirectory: "./coverage-target",
      thresholds: {
        statements: 98,
        branches: 98,
        functions: 100,
        lines: 98,
        perFile: false,
      },
    },
    setupFiles: ["./src/setup-tests.ts"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
