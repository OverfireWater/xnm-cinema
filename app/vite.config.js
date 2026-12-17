import { defineConfig } from "vite";
export default defineConfig({
  server: {
    proxy: {
      "/api/search": "http://127.0.0.1:8901",
    },
  },
});
