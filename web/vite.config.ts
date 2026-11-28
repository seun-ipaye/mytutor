import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// server.fs.allow: lessons/topics.json lives one level up, shared with the backend
export default defineConfig({ plugins: [react()], server: { fs: { allow: [".."] } } });
