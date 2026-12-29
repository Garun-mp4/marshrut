import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

// A separate, portable guide. No application server or public assets required.
export default defineConfig({
  root: "design",
  publicDir: false,
  base: "./",
  plugins: [react(), viteSingleFile()],
  preview: { host: "localhost", port: 5180, strictPort: true },
});
