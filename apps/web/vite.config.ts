import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  // Relative base so the same build works on the web and inside the Android WebView (file://).
  base: "./",
  plugins: [react()],
  resolve: {
    alias: {
      "@bhbusao/core": path.resolve(__dirname, "../../packages/core/src/index.ts"),
    },
  },
  server: { port: 5173 },
});
