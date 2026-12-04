import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// server.fs.allow: lessons/topics.json lives one level up, shared with the backend
// proxy: the glyph capture page (?glyphs) runs on an iPad over wifi, which can't reach the backend's localhost
export default defineConfig({
  plugins: [react()],
  server: { fs: { allow: [".."] }, proxy: { "/glyphs": "http://localhost:8000" } },
});
