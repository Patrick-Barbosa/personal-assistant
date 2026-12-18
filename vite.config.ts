import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    // Dev: mesma origem da página, como em produção (backend em :8000).
    proxy: {
      "/api": "http://127.0.0.1:8000",
    },
  },
});
