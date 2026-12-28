import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
const apiPort = loadEnv("production", ".", "MR_").MR_AUDIT_API || "8000";
const proxy = {
  "/api": {
    target: "http://127.0.0.1:" + Number(apiPort),
    changeOrigin: false,
  },
};
export default defineConfig({
  plugins: [react()],
  server: { proxy },
  preview: { proxy },
});
