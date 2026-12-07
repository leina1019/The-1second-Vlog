import type { TitleSettings } from "@/types";

/** タイトル文字をスタイルに応じて描画する（プレビュー・書き出し共通） */
export function drawTitleOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  { text, style }: TitleSettings,
  now: Date = new Date(),
) {
  if (!text || style === "none") return;

  ctx.save();
  const centerX = width / 2;
  const centerY = height / 2;

  switch (style) {
    case "simple":
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `bold ${height * 0.08}px "Inter", sans-serif`;
      ctx.shadowColor = "rgba(0,0,0,0.6)";
      ctx.shadowBlur = 12;
      ctx.fillStyle = "white";
      ctx.fillText(text, centerX, centerY);
      break;

    case "minimal":
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.font = `300 ${height * 0.045}px "Inter", sans-serif`;
      ctx.letterSpacing = "6px";
      ctx.fillStyle = "white";
      ctx.fillText(text.toUpperCase(), centerX, height * 0.92);
      break;

    case "camcorder": {
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      ctx.font = `${height * 0.04}px "JetBrains Mono", monospace`;
      ctx.fillStyle = "#FFD700";
      const timeStr = now.toLocaleTimeString("en-US", { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
      const dateStr = now.toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric" }).toUpperCase();
      ctx.fillText(`REC  ${timeStr}`, width * 0.06, height * 0.88);
      ctx.fillText(dateStr, width * 0.06, height * 0.94);
      ctx.textAlign = "right";
      ctx.fillText(text.toUpperCase(), width * 0.94, height * 0.94);
      break;
    }

    case "cinematic": {
      const barHeight = height * 0.12;
      ctx.fillStyle = "black";
      ctx.fillRect(0, 0, width, barHeight);
      ctx.fillRect(0, height - barHeight, width, barHeight);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `italic 500 ${height * 0.05}px "Inter", serif`;
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.letterSpacing = "6px";
      ctx.fillText(text, centerX, height - barHeight / 2);
      break;
    }

    case "magazine":
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      // 総称ファミリーの serif はクォートしない（"serif" と書くと「serif という名前のフォント」扱いになる）
      ctx.font = `italic 700 ${height * 0.12}px serif`;
      ctx.fillStyle = "white";
      ctx.shadowColor = "rgba(0,0,0,0.3)";
      ctx.shadowBlur = 8;
      ctx.fillText(text, centerX, centerY);
      break;
  }
  ctx.restore();
}

/** 動画をキャンバスいっぱいに（はみ出す部分は切り取って）描画する */
export function drawVideoCover(ctx: CanvasRenderingContext2D, video: HTMLVideoElement, width: number, height: number) {
  const vWidth = video.videoWidth;
  const vHeight = video.videoHeight;
  if (!vWidth || !vHeight) return;
  const scale = Math.max(width / vWidth, height / vHeight);
  const drawW = vWidth * scale;
  const drawH = vHeight * scale;
  ctx.drawImage(video, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
}

/** video を指定時刻にシークし、シーク完了（またはタイムアウト）まで待つ */
export function seekVideo(video: HTMLVideoElement, time: number, timeoutMs = 2000): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      video.removeEventListener("seeked", done);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    video.addEventListener("seeked", done);
    video.currentTime = time;
  });
}
