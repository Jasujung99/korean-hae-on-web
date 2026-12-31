import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const designSystem = fileURLToPath(new URL("../../src/design-system", import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@design": designSystem } },
  test: { environment: "node", include: ["server/**/*.test.ts", "shared/**/*.test.ts", "src/**/*.test.tsx"] },
});
