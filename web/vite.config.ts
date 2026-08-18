import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

const dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => {
  // The backend port comes from the shared env files — repo-root .env is
  // canonical, server/.env may override (mirroring the server's own loader).
  // A real PORT environment variable wins over both.
  const rootEnv = loadEnv(mode, path.resolve(dirname, ".."), "");
  const serverEnv = loadEnv(mode, path.resolve(dirname, "../server"), "");
  const apiPort = process.env.PORT ?? serverEnv.PORT ?? rootEnv.PORT ?? "3001";

  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        "/api": {
          target: `http://localhost:${apiPort}`,
          changeOrigin: true,
        },
      },
    },
  };
});
