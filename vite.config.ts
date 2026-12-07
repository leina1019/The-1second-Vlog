import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vite";

// ffmpeg.wasm はマルチスレッド版を使っていないため COOP/COEP は必須ではないが、
// 将来 @ffmpeg/core-mt に切り替える場合に備えて付けておく（vercel.json と揃えること）
const crossOriginIsolationHeaders = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // @ffmpeg/ffmpeg は内部で Worker を new URL(..., import.meta.url) で読み込むため、
  // Vite の事前バンドルに含めると dev サーバーで Worker が起動せず書き出しが止まる
  optimizeDeps: {
    exclude: ["@ffmpeg/ffmpeg", "@ffmpeg/util"],
  },
  server: { headers: crossOriginIsolationHeaders },
  preview: { headers: crossOriginIsolationHeaders },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
});
