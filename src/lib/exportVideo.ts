import { FFmpeg, type FFFSType } from "@ffmpeg/ffmpeg";
import { fetchFile } from "@ffmpeg/util";
// ffmpeg のコア（約32MB）は外部CDNではなく自前で配信する（バージョンも package.json で固定）
import ffmpegCoreURL from "@ffmpeg/core?url";
import ffmpegWasmURL from "@ffmpeg/core/wasm?url";
import type { VideoClip } from "@/types";

export const EXPORT_WIDTH = 1280;
export const EXPORT_HEIGHT = 720;
export const EXPORT_FPS = 60;

const AUDIO_RATE = 44100;
const AUDIO_CHANNELS = 2;
const BYTES_PER_SAMPLE_FRAME = AUDIO_CHANNELS * 2; // s16le ステレオ
const INPUT_DIR = "/input";

let ffmpegPromise: Promise<FFmpeg> | null = null;

/** ffmpeg.wasm を一度だけ読み込む（失敗したら次回やり直せるようにする） */
function loadFFmpeg(): Promise<FFmpeg> {
  if (!ffmpegPromise) {
    ffmpegPromise = (async () => {
      const ffmpeg = new FFmpeg();
      if (import.meta.env.DEV) {
        ffmpeg.on("log", ({ message }) => console.debug("[ffmpeg]", message));
      }
      await ffmpeg.load({ coreURL: ffmpegCoreURL, wasmURL: ffmpegWasmURL });
      await ffmpeg.createDir(INPUT_DIR);
      return ffmpeg;
    })().catch((err) => {
      ffmpegPromise = null;
      throw err;
    });
  }
  return ffmpegPromise;
}

/** 各クリップの書き出しフレーム数。丸め誤差が積み重ならないよう、累積時間から計算する */
export function framesPerClip(clips: VideoClip[], fps = EXPORT_FPS): number[] {
  let elapsed = 0;
  return clips.map((clip) => {
    const startFrame = Math.round(elapsed * fps);
    elapsed += clip.clipDuration;
    return Math.round(elapsed * fps) - startFrame;
  });
}

/** バイト列を指定の長さに揃える（足りなければ 0 = 無音で埋め、長ければ切る） */
function fitLength(data: Uint8Array, length: number): Uint8Array {
  if (data.length === length) return data;
  const out = new Uint8Array(length);
  out.set(data.subarray(0, length));
  return out;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0));
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

interface ExportOptions {
  clips: VideoClip[];
  /** clipIndex のクリップの、クリップ内 localTime 秒のフレームを canvas に描画する */
  renderFrame: (canvas: HTMLCanvasElement, clipIndex: number, localTime: number) => Promise<void>;
  onProgress: (phase: "rendering" | "encoding", percent: number) => void;
}

/**
 * クリップを 1 本の mp4 に書き出す。
 *
 * - メモリを抑えるため、クリップごとに「フレーム描画 → H.264 にエンコード → フレーム削除」を行う
 * - 元動画は WORKERFS でマウントして読むので、ffmpeg のメモリにコピーしない
 * - 映像は生の H.264（Annex B）、音声は生の PCM でクリップごとに取り出し、JS 側でバイト列のまま連結する
 *   （ffmpeg.wasm の concat デマクサはクリップが多いとタブごとクラッシュするため使わない）
 * - 音声は各クリップの長さぴったりのサンプル数に揃えるので、クリップが増えても音ズレしない
 */
export async function exportVideo({ clips, renderFrame, onProgress }: ExportOptions): Promise<Blob> {
  const ffmpeg = await loadFFmpeg();
  const frameCounts = framesPerClip(clips);
  const totalFrames = frameCounts.reduce((a, b) => a + b, 0);

  const canvas = document.createElement("canvas");
  canvas.width = EXPORT_WIDTH;
  canvas.height = EXPORT_HEIGHT;

  const createdFiles = new Set<string>();
  const run = async (args: string[], what: string) => {
    const code = await ffmpeg.exec(args);
    if (code !== 0) throw new Error(`${what}に失敗しました (ffmpeg exit ${code})`);
  };
  const takeFile = async (name: string): Promise<Uint8Array> => {
    const data = await ffmpeg.readFile(name);
    await ffmpeg.deleteFile(name);
    createdFiles.delete(name);
    if (typeof data === "string") throw new Error(`${name} の読み込みに失敗しました`);
    return data;
  };

  const videoChunks: Uint8Array[] = [];
  const audioChunks: Uint8Array[] = [];
  let framesDone = 0;

  try {
    for (let i = 0; i < clips.length; i++) {
      const clip = clips[i];
      const frames = frameCounts[i];
      if (frames === 0) continue;

      // 音声のサンプル数もフレームと同じく累積で計算し、全体の長さを映像と一致させる
      const startSample = Math.round((framesDone / EXPORT_FPS) * AUDIO_RATE);
      const endSample = Math.round(((framesDone + frames) / EXPORT_FPS) * AUDIO_RATE);
      const audioBytes = (endSample - startSample) * BYTES_PER_SAMPLE_FRAME;
      const duration = ((endSample - startSample) / AUDIO_RATE).toFixed(6);

      // --- 映像: このクリップのフレームだけを描画して H.264 にエンコード ---
      const framePaths: string[] = [];
      for (let f = 0; f < frames; f++) {
        await renderFrame(canvas, i, f / EXPORT_FPS);
        const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.85));
        if (!blob) throw new Error("フレーム画像の作成に失敗しました");
        const name = `f${f.toString().padStart(5, "0")}.jpg`;
        await ffmpeg.writeFile(name, await fetchFile(blob));
        createdFiles.add(name);
        framePaths.push(name);
        framesDone++;
        onProgress("rendering", Math.round((framesDone / totalFrames) * 90));
      }

      const segment = `seg${i}.h264`;
      createdFiles.add(segment);
      await run(
        [
          "-framerate", String(EXPORT_FPS),
          "-i", "f%05d.jpg",
          "-frames:v", String(frames),
          "-c:v", "libx264",
          "-pix_fmt", "yuv420p",
          "-preset", "ultrafast",
          "-crf", "23",
          segment,
        ],
        `${i + 1}番目のクリップの映像エンコード`,
      );
      for (const name of framePaths) {
        await ffmpeg.deleteFile(name);
        createdFiles.delete(name);
      }
      videoChunks.push(await takeFile(segment));

      // --- 音声: 元動画から切り出す。音声がない動画は無音にする ---
      const pcm = `audio${i}.pcm`;
      const ext = clip.file.name.split(".").pop() || "mp4";
      const inputName = `clip.${ext}`;
      createdFiles.add(pcm);
      await ffmpeg.mount("WORKERFS" as FFFSType, { blobs: [{ name: inputName, data: clip.file }] }, INPUT_DIR);
      let audioCode: number;
      try {
        audioCode = await ffmpeg.exec([
          "-ss", String(clip.startTime),
          "-i", `${INPUT_DIR}/${inputName}`,
          "-vn",
          // 先頭のタイムスタンプを0に揃え、無音で埋めてから長さぴったりに切る
          "-af", `asetpts=PTS-STARTPTS,apad=whole_dur=${duration},atrim=duration=${duration}`,
          "-ac", String(AUDIO_CHANNELS),
          "-ar", String(AUDIO_RATE),
          "-f", "s16le",
          "-c:a", "pcm_s16le",
          pcm,
        ]);
      } finally {
        await ffmpeg.unmount(INPUT_DIR);
      }
      let audio: Uint8Array = new Uint8Array(0);
      if (audioCode === 0) {
        audio = await takeFile(pcm);
      } else {
        try {
          await ffmpeg.deleteFile(pcm);
        } catch {
          /* 作られていなければ無視 */
        }
        createdFiles.delete(pcm);
      }
      // 音声がない動画は無音に。端数のずれも含めて、必ずクリップの長さぴったりにする
      audioChunks.push(fitLength(audio, audioBytes));
    }

    onProgress("encoding", 92);
    createdFiles.add("video.h264");
    await ffmpeg.writeFile("video.h264", concatBytes(videoChunks));
    videoChunks.length = 0;
    createdFiles.add("audio.pcm");
    await ffmpeg.writeFile("audio.pcm", concatBytes(audioChunks));
    audioChunks.length = 0;

    onProgress("encoding", 95);
    createdFiles.add("out.mp4");
    await run(
      [
        "-framerate", String(EXPORT_FPS),
        "-i", "video.h264",
        "-f", "s16le",
        "-ar", String(AUDIO_RATE),
        "-ac", String(AUDIO_CHANNELS),
        "-i", "audio.pcm",
        "-map", "0:v:0",
        "-map", "1:a:0",
        "-c:v", "copy",
        "-c:a", "aac",
        "-b:a", "160k",
        "-movflags", "+faststart",
        "out.mp4",
      ],
      "最終的な動画の作成",
    );

    const data = await takeFile("out.mp4");
    onProgress("encoding", 100);
    return new Blob([data as Uint8Array<ArrayBuffer>], { type: "video/mp4" });
  } finally {
    // 成功・失敗にかかわらず、ffmpeg のメモリに残ったファイルを消す
    for (const name of createdFiles) {
      try {
        await ffmpeg.deleteFile(name);
      } catch {
        /* 既に消えているファイルは無視 */
      }
    }
  }
}
