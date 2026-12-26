import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import discovery from "./api/discovery.mjs";
function api(server) {
  server.middlewares.use("/api/discovery", discovery);
}
export default defineConfig({
  plugins: [
    react(),
    { name: "discovery", configureServer: api, configurePreviewServer: api },
  ],
  build: { chunkSizeWarningLimit: 1500 },
});
