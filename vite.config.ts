/// <reference types="vitest" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // The API server holds the Anthropic key; the browser never sees it.
    proxy: { "/api": "http://localhost:8787" },
  },
  test: {
    globals: true,
    environment: "node",
  },
});
