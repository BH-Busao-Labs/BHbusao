import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  // Relative base so the same build works on the web and inside the Android WebView (file://).
  base: "./",
  plugins: [react()],
  build: {
    // Old Android WebViews (minSdk 24) do not understand optional chaining
    // or nullish coalescing; transpile the shared UI for them.
    target: "es2017",
  },
  resolve: {
    alias: {
      "@bhbusao/core": path.resolve(__dirname, "../../packages/core/src/index.ts"),
    },
  },
  server: { port: 5173 },
});
