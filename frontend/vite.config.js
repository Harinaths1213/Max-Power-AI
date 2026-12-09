import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const tunnelHost = process.env.MAXPOWER_TUNNEL_HOST;

export default defineConfig({
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 5173,
    allowedHosts: tunnelHost ? [tunnelHost] : [],
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
    },
  },
});
