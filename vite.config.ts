import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { lanSyncPlugin } from "./vite-lan-sync";

export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile(), lanSyncPlugin()],
  server: {
    host: true,
    port: Number(process.env.PORT) || 5173,
  },
});
