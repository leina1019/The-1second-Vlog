// E2E テスト用の短い動画を ffmpeg で生成する（e2e/fixtures/ に出力。git 管理外）
// Playwright 付属の Chromium は H.264 を再生できないため VP9/Opus の WebM で作る
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const outDir = path.resolve(import.meta.dirname, "../e2e/fixtures");
mkdirSync(outDir, { recursive: true });

const ff = (args) => {
  const r = spawnSync("ffmpeg", ["-loglevel", "error", "-y", ...args], { stdio: "inherit" });
  if (r.error) throw new Error("ffmpeg が見つかりません。インストールしてください（例: brew install ffmpeg）");
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${args.join(" ")}`);
};

const fixtures = {
  // 横長・音声あり・3秒
  "landscape_audio.webm": ["-f", "lavfi", "-i", "testsrc=size=640x360:rate=30", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "3", "-c:v", "libvpx-vp9", "-c:a", "libopus"],
  // 縦長・音声なし・3秒
  "portrait_noaudio.webm": ["-f", "lavfi", "-i", "testsrc2=size=360x640:rate=30", "-t", "3", "-c:v", "libvpx-vp9"],
  // 1秒未満の短い動画（音声あり）
  "short_0.5s.webm": ["-f", "lavfi", "-i", "color=c=red:size=640x360:rate=30", "-f", "lavfi", "-i", "sine=frequency=880", "-t", "0.5", "-c:v", "libvpx-vp9", "-c:a", "libopus"],
};

for (const [name, args] of Object.entries(fixtures)) {
  const file = path.join(outDir, name);
  if (!existsSync(file)) ff([...args, file]);
}

// 壊れた動画ファイル（中身がランダムなバイト列）
const broken = path.join(outDir, "broken.mp4");
if (!existsSync(broken)) {
  writeFileSync(broken, Buffer.from(Array.from({ length: 2048 }, (_, i) => (i * 7919) % 256)));
}

console.log(`fixtures ready: ${outDir}`);
