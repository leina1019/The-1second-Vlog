import { useCallback, useEffect, useRef, useState } from "react";
import type { TitleSettings, VideoClip } from "@/types";
import { Button } from "@/components/ui/button";
import { AlertCircle, CheckCircle2, Clapperboard, Download, Loader2, Play, Pause } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { EXPORT_HEIGHT, EXPORT_WIDTH, exportVideo } from "@/lib/exportVideo";
import { drawTitleOverlay, drawVideoCover, seekVideo } from "@/lib/videoCanvas";

interface VideoPreviewProps {
  clips: VideoClip[];
  titleSettings: TitleSettings;
}

type MediaStatus = "ready" | "error";

interface MediaEntry {
  video: HTMLVideoElement;
  url: string;
}

interface ExportResult {
  blob: Blob;
  /** どの状態から書き出したか。クリップやタイトルが変わったら作り直しが必要 */
  clips: VideoClip[];
  titleSettings: TitleSettings;
}

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 2000);
}

/** 全体の time 秒が、どのクリップの何秒目にあたるか */
function locateClip(clips: VideoClip[], time: number): { index: number; localTime: number } | null {
  let start = 0;
  for (let i = 0; i < clips.length; i++) {
    const end = start + clips[i].clipDuration;
    const isLast = i === clips.length - 1;
    if (time < end || (isLast && time <= end + 1e-6)) {
      return { index: i, localTime: Math.min(Math.max(0, time - start), clips[i].clipDuration - 0.01) };
    }
    start = end;
  }
  return null;
}

function disposeMedia({ video, url }: MediaEntry) {
  video.pause();
  video.removeAttribute("src");
  video.load();
  URL.revokeObjectURL(url);
}

export function VideoPreview({ clips, titleSettings }: VideoPreviewProps) {
  const videoCanvasRef = useRef<HTMLCanvasElement>(null);
  const textCanvasRef = useRef<HTMLCanvasElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [isExporting, setIsExporting] = useState(false);
  const [exportPhase, setExportPhase] = useState<"rendering" | "encoding">("rendering");
  const [exportProgress, setExportProgress] = useState(0);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [exportResult, setExportResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mediaStatus, setMediaStatus] = useState<Record<string, MediaStatus>>({});

  const mediaRef = useRef(new Map<string, MediaEntry>());
  const clipsRef = useRef(clips);
  const isPlayingRef = useRef(false);
  const currentTimeRef = useRef(0);
  const playOriginRef = useRef(0);
  const renderTokenRef = useRef(0);
  const activeVideoRef = useRef<HTMLVideoElement | null>(null);

  const totalDuration = clips.reduce((acc, clip) => acc + clip.clipDuration, 0);
  const displayTime = Math.min(currentTime, totalDuration);
  const isReady = clips.every((clip) => mediaStatus[clip.id] !== undefined);
  const failedClips = clips.filter((clip) => mediaStatus[clip.id] === "error");
  // 書き出し後にクリップやタイトルを変えたら、保存ボタンを「作成」に戻す
  const exportBlob =
    exportResult && exportResult.clips === clips && exportResult.titleSettings === titleSettings ? exportResult.blob : null;

  useEffect(() => {
    clipsRef.current = clips;
    isPlayingRef.current = isPlaying;
  });

  // --- クリップごとの <video> を用意する（追加されたものは作成、削除されたものは破棄） ---
  useEffect(() => {
    const media = mediaRef.current;
    const ids = new Set(clips.map((c) => c.id));
    for (const [id, entry] of media) {
      if (!ids.has(id)) {
        disposeMedia(entry);
        media.delete(id);
      }
    }
    for (const clip of clips) {
      if (media.has(clip.id)) continue;
      const url = URL.createObjectURL(clip.file);
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      const markStatus = (status: MediaStatus) => {
        // 破棄済みの古い要素からのイベントは無視する
        if (media.get(clip.id)?.video !== video) return;
        setMediaStatus((prev) => ({ ...prev, [clip.id]: status }));
      };
      video.addEventListener("loadeddata", () => markStatus("ready"), { once: true });
      video.addEventListener("error", () => markStatus("error"), { once: true });
      video.src = url;
      video.load(); // iOS Safari 等への明示的なロード指示
      media.set(clip.id, { video, url });
    }
  }, [clips]);

  // アンマウント時にすべて破棄
  useEffect(() => {
    const media = mediaRef.current;
    return () => {
      media.forEach(disposeMedia);
      media.clear();
    };
  }, []);

  // --- タイトル文字は専用の Canvas に描画しておき、プレビューでは重ねて表示・書き出しでは合成する ---
  useEffect(() => {
    const canvas = textCanvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let cancelled = false;
    const draw = () => {
      if (cancelled) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      drawTitleOverlay(ctx, canvas.width, canvas.height, titleSettings);
    };
    draw();
    // Web フォントの読み込みが終わったら描き直す
    document.fonts?.ready.then(draw);
    return () => {
      cancelled = true;
    };
  }, [titleSettings]);

  // --- プレビューの1フレーム描画 ---
  const renderPreview = useCallback(async (time: number) => {
    const token = ++renderTokenRef.current;
    const canvas = videoCanvasRef.current;
    const ctx = canvas?.getContext("2d", { alpha: false });
    if (!canvas || !ctx) return;

    const currentClips = clipsRef.current;
    const loc = locateClip(currentClips, time);
    const clip = loc ? currentClips[loc.index] : null;
    const video = clip ? mediaRef.current.get(clip.id)?.video : undefined;

    if (!loc || !clip || !video || video.readyState < 2) {
      ctx.fillStyle = "black";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const expectedTime = clip.startTime + loc.localTime;
    if (isPlayingRef.current) {
      // 前のクリップの動画は止める
      if (activeVideoRef.current && activeVideoRef.current !== video) activeVideoRef.current.pause();
      activeVideoRef.current = video;
      if (Math.abs(video.currentTime - expectedTime) > 0.15) video.currentTime = expectedTime;
      if (video.paused) video.play().catch(() => {});

      // 切り替え時に黒くならないよう、終了0.1秒前に次のクリップを先頭へシークしておく
      const next = currentClips[loc.index + 1];
      if (next && clip.clipDuration - loc.localTime < 0.1) {
        const nextVideo = mediaRef.current.get(next.id)?.video;
        if (nextVideo && nextVideo.paused && Math.abs(nextVideo.currentTime - next.startTime) > 0.05) {
          nextVideo.currentTime = next.startTime;
        }
      }
    } else if (Math.abs(video.currentTime - expectedTime) > 0.01) {
      // 停止中はシーク完了を待ってから描く（待たないと1つ前のフレームが描かれる）
      await seekVideo(video, expectedTime, 1000);
      if (token !== renderTokenRef.current) return; // より新しい描画要求があれば任せる
    }

    ctx.fillStyle = "black";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawVideoCover(ctx, video, canvas.width, canvas.height);
  }, []);

  // 停止中は、クリップの変更・読み込み完了のたびに現在位置を描き直す
  useEffect(() => {
    if (!isPlaying && !isExporting) void renderPreview(Math.min(currentTimeRef.current, totalDuration));
  }, [clips, mediaStatus, isPlaying, isExporting, totalDuration, renderPreview]);

  // --- 再生ループ ---
  useEffect(() => {
    if (!isPlaying || totalDuration <= 0) return;
    const media = mediaRef.current;
    // 停止した位置から再開（最後まで再生済みなら頭から）
    const startAt = currentTimeRef.current >= totalDuration - 0.05 ? 0 : currentTimeRef.current;
    playOriginRef.current = performance.now() - startAt * 1000;

    let raf = 0;
    const tick = (now: number) => {
      let t = (now - playOriginRef.current) / 1000;
      if (t >= totalDuration) {
        playOriginRef.current = now;
        t = 0;
      }
      currentTimeRef.current = t;
      setCurrentTime(t);
      void renderPreview(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      media.forEach(({ video }) => video.pause());
      activeVideoRef.current = null;
    };
  }, [isPlaying, totalDuration, renderPreview]);

  const handleSeek = (time: number) => {
    currentTimeRef.current = time;
    setCurrentTime(time);
    if (isPlaying) {
      playOriginRef.current = performance.now() - time * 1000;
    } else {
      void renderPreview(time);
    }
  };

  const showMessage = (message: string, ms: number) => {
    setSuccessMessage(message);
    setTimeout(() => setSuccessMessage((current) => (current === message ? null : current)), ms);
  };

  // --- 書き出し ---
  const handleCreate = async () => {
    if (isExporting || !isReady || clips.length === 0) return;

    setIsExporting(true);
    setIsPlaying(false);
    setExportPhase("rendering");
    setExportProgress(0);
    setError(null);

    const snapshotClips = clips;
    const snapshotTitle = titleSettings;
    try {
      const blob = await exportVideo({
        clips: snapshotClips,
        renderFrame: async (canvas, clipIndex, localTime) => {
          const ctx = canvas.getContext("2d", { alpha: false });
          if (!ctx) throw new Error("Canvas が使えません");
          ctx.fillStyle = "black";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          const clip = snapshotClips[clipIndex];
          const video = mediaRef.current.get(clip.id)?.video;
          if (video && video.readyState >= 1) {
            const target = Math.min(clip.startTime + localTime, Math.max(0, video.duration - 0.01));
            await seekVideo(video, target);
            drawVideoCover(ctx, video, canvas.width, canvas.height);
          }
          if (textCanvasRef.current) ctx.drawImage(textCanvasRef.current, 0, 0, canvas.width, canvas.height);
        },
        onProgress: (phase, percent) => {
          setExportPhase(phase);
          setExportProgress(percent);
        },
      });
      setExportResult({ blob, clips: snapshotClips, titleSettings: snapshotTitle });
      showMessage("動画が完成しました！\n下部ボタンから保存してください", 5000);
    } catch (err) {
      console.error(err);
      const errMsg = err instanceof Error ? err.message : String(err);
      setError(`作成エラー: ${errMsg}`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleSave = async () => {
    if (!exportBlob) return;
    const fileName = `vlog-${Date.now()}.mp4`;
    const file = new File([exportBlob], fileName, { type: "video/mp4" });
    const canShareFile = typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });

    if (navigator.share && canShareFile) {
      try {
        await navigator.share({ files: [file], title: "The 1s Vlog." });
        showMessage("保存完了しました✅", 3000);
      } catch (err) {
        // 共有シートを閉じただけなら何もしない
        if (err instanceof DOMException && err.name === "AbortError") return;
        triggerDownload(exportBlob, fileName);
        showMessage("ダウンロードを開始しました", 3000);
      }
    } else {
      triggerDownload(exportBlob, fileName);
      showMessage("ダウンロードを開始しました", 3000);
    }
  };

  const handleMainAction = () => (exportBlob ? handleSave() : handleCreate());

  return (
    <div className="space-y-4 relative">
      <AnimatePresence>
        {successMessage && (
          <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="absolute top-4 left-1/2 -translate-x-1/2 z-50 bg-black text-white rounded-full px-5 py-2.5 shadow-2xl flex items-center gap-2.5 border border-white/20 whitespace-nowrap"
          >
            <CheckCircle2 className="w-4 h-4 text-green-400 shrink-0" />
            <span className="text-[11px] font-bold tracking-wide">
              {successMessage.split("\n").map((line, i) => (
                <span key={i}>{line}{i === 0 && successMessage.includes("\n") && <br />}</span>
              ))}
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="relative aspect-video max-h-[60vh] mx-auto bg-black rounded-[2rem] overflow-hidden border-4 border-white shadow-xl group">
        {/* 二階建てCanvas: 下が映像、上がタイトル文字 */}
        <canvas ref={videoCanvasRef} width={EXPORT_WIDTH} height={EXPORT_HEIGHT} className="absolute inset-0 w-full h-full object-contain" />
        <canvas ref={textCanvasRef} width={EXPORT_WIDTH} height={EXPORT_HEIGHT} className="absolute inset-0 w-full h-full object-contain pointer-events-none" />

        <AnimatePresence>
          {(isExporting || !isReady) && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="absolute inset-0 flex flex-col items-center justify-center bg-black/80 backdrop-blur-md z-30"
            >
              <Loader2 className="w-10 h-10 text-[var(--color-accent)] animate-spin mb-4" />
              <p className="text-white text-[10px] font-bold tracking-[0.2em] uppercase opacity-60">
                {!isExporting ? "Preparing Media" : exportPhase === "rendering" ? "Rendering Frames" : "Encoding Video"}
              </p>
              {isExporting && (
                <div className="w-40 mt-4">
                  <div className="h-1 bg-white/10 rounded-full overflow-hidden">
                    <motion.div className="h-full bg-[var(--color-accent)]" animate={{ width: `${exportProgress}%` }} transition={{ duration: 0.3 }} />
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {!isPlaying && !isExporting && isReady && clips.length > 0 && (
          <div className="absolute inset-0 flex items-center justify-center cursor-pointer z-10" onClick={() => setIsPlaying(true)}>
            <motion.div whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }} className="w-16 h-16 rounded-full bg-white/20 backdrop-blur-md flex items-center justify-center border border-white/30 text-white shadow-2xl">
              <Play className="w-6 h-6 fill-current ml-1" />
            </motion.div>
          </div>
        )}
      </div>

      <div className="space-y-4">
        <div className="bg-white/90 backdrop-blur-xl p-5 rounded-[2.5rem] border border-black/5 shadow-sm space-y-4">
          <div className="flex items-center gap-5">
            <button
              onClick={() => setIsPlaying(!isPlaying)}
              disabled={clips.length === 0 || isExporting || !isReady}
              aria-label={isPlaying ? "一時停止" : "再生"}
              className="w-12 h-12 rounded-full bg-[var(--color-accent)] hover:bg-[var(--color-accent)]/90 flex items-center justify-center text-white shadow-lg shadow-[var(--color-accent)]/20 active:scale-95 transition-all disabled:opacity-30 disabled:grayscale"
            >
              {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
            </button>

            <div className="flex-1 space-y-2">
              <input
                type="range"
                aria-label="再生位置"
                min={0}
                max={totalDuration || 1}
                step={0.01}
                value={displayTime}
                onChange={(e) => handleSeek(parseFloat(e.target.value))}
                className="w-full h-1.5 bg-black/5 rounded-full appearance-none cursor-pointer accent-[var(--color-accent)] transition-all"
                style={{
                  background: `linear-gradient(to right, var(--color-accent) ${(displayTime / (totalDuration || 1)) * 100}%, #eee 0%)`,
                }}
              />
              <div className="flex justify-between items-center text-[10px] font-bold font-mono tracking-tighter text-black/30 px-0.5">
                <span className={displayTime > 0 ? "text-[var(--color-accent)]" : ""}>{displayTime.toFixed(1)}s</span>
                <span>{totalDuration.toFixed(1)}s</span>
              </div>
            </div>
          </div>
        </div>

        <Button
          variant="accent"
          onClick={handleMainAction}
          disabled={clips.length === 0 || isExporting || !isReady}
          className="w-full h-14 rounded-[2rem] font-bold shadow-xl shadow-[var(--color-accent)]/30 text-base active:scale-95 transition-transform"
        >
          {isExporting || (!isReady && clips.length > 0) ? (
            <Loader2 className="w-5 h-5 mr-3 animate-spin" />
          ) : exportBlob ? (
            <Download className="w-5 h-5 mr-3" />
          ) : (
            <Clapperboard className="w-5 h-5 mr-3" />
          )}
          {isExporting
            ? "動画を作成中..."
            : !isReady && clips.length > 0
              ? "動画を読み込み中..."
              : exportBlob
                ? "動画を保存する"
                : "動画を作成する"}
        </Button>
      </div>

      {failedClips.length > 0 && (
        <div className="p-4 bg-amber-50 text-amber-700 rounded-2xl flex items-center gap-3 border border-amber-100">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <p className="text-[11px] font-bold leading-tight">
            再生できない動画があります（{failedClips.map((c) => c.file.name).join("、")}）。この部分は黒い画面になります。
          </p>
        </div>
      )}

      {error && (
        <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
          className="p-4 bg-red-50 text-red-500 rounded-2xl flex items-center gap-3 border border-red-100"
        >
          <AlertCircle className="w-5 h-5 shrink-0" />
          <p className="text-[11px] font-bold leading-tight">{error}</p>
        </motion.div>
      )}
    </div>
  );
}
