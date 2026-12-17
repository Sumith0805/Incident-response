import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In dev mode, calls to /api go to the Python server, so the browser never needs any API key.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": "http://localhost:8000" },
  },
});
