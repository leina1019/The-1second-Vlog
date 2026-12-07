import { useState } from "react";
import { VideoUploader } from "@/components/VideoUploader";
import { ClipTimeline } from "@/components/ClipTimeline";
import { VideoPreview } from "@/components/VideoPreview";
import { VideoClip, TitleSettings, TEXT_STYLES } from "@/types";
import { motion, AnimatePresence } from "motion/react";
import { Plus, Type, ChevronDown, ChevronUp, Share2, AlertCircle, X } from "lucide-react";
import { cn } from "@/lib/utils";

/** 1クリップあたりの最大の長さ（秒） */
const MAX_CLIP_DURATION = 1.0;

/** 動画の長さ（秒）を読む。読めない動画は null（10秒で打ち切り） */
function readVideoDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    let settled = false;
    const finish = (duration: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
      resolve(duration);
    };
    const timer = setTimeout(() => finish(null), 10_000);
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.onloadedmetadata = () =>
      finish(Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null);
    video.onerror = () => finish(null);
    video.src = url;
  });
}

export default function App() {
  const [clips, setClips] = useState<VideoClip[]>([]);
  const [titleSettings, setTitleSettings] = useState<TitleSettings>({
    text: "",
    style: "simple",
  });
  const [showTitleSettings, setShowTitleSettings] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleUpload = async (files: File[]) => {
    const durations = await Promise.all(files.map(readVideoDuration));
    const newClips: VideoClip[] = [];
    const rejected: string[] = [];

    files.forEach((file, i) => {
      const duration = durations[i];
      if (duration === null) {
        rejected.push(file.name);
        return;
      }
      newClips.push({
        id: crypto.randomUUID(),
        file,
        thumbnail: "",
        duration,
        startTime: 0,
        // 1秒未満の動画はその長さだけ使う（プレビューと書き出しの長さを一致させるため）
        clipDuration: Math.min(MAX_CLIP_DURATION, duration),
      });
    });

    setUploadError(
      rejected.length > 0 ? `読み込めない動画があったため追加しませんでした：${rejected.join("、")}` : null,
    );
    if (newClips.length > 0) setClips((prev) => [...prev, ...newClips]);
  };

  const handleUpdateClip = (id: string, updates: Partial<VideoClip>) => {
    setClips((prev) =>
      prev.map((clip) => (clip.id === id ? { ...clip, ...updates } : clip))
    );
  };

  const handleRemoveClip = (id: string) => {
    setClips((prev) => prev.filter((clip) => clip.id !== id));
  };

  const handleReorderClips = (newClips: VideoClip[]) => {
    setClips(newClips);
  };

  return (
    <div className="min-h-screen bg-[var(--color-bg)] text-[var(--color-text)] font-sans pb-24">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-black/5 px-4 py-3 flex items-center justify-between shadow-sm">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-display font-bold tracking-tight text-black italic">
            The 1s Vlog<span className="text-[var(--color-accent)] not-italic">.</span>
          </h1>
          <div className="text-[9px] font-bold text-[var(--color-accent)] border border-[var(--color-accent)]/20 bg-[var(--color-accent)]/5 px-1.5 py-0.5 rounded-md uppercase tracking-tighter">
            Free
          </div>
        </div>
        <button
          onClick={() => {
            if (navigator.share) {
              navigator
                .share({
                  title: "The 1s Vlog.",
                  text: "1秒動画を繋げるVlogアプリ",
                  url: window.location.href,
                })
                .catch(() => {
                  /* 共有シートを閉じた場合など */
                });
            } else {
              navigator.clipboard
                .writeText(window.location.href)
                .then(() => alert("リンクをコピーしました"))
                .catch(() => alert(window.location.href));
            }
          }}
          aria-label="このアプリを共有"
          className="w-10 h-10 rounded-full flex items-center justify-center bg-black/5 hover:bg-black/10 active:scale-90 transition-all border border-black/5"
        >
          <Share2 className="w-5 h-5 text-black/60" />
        </button>
      </header>

      <main className="max-w-md mx-auto p-4 space-y-6">
        {/* Preview Section */}
        <section className="sticky top-[61px] z-10 bg-[var(--color-bg)] pb-3 -mx-4 px-4 border-b border-[var(--color-border)] shadow-sm">
          <VideoPreview clips={clips} titleSettings={titleSettings} />
        </section>

        {/* Title Settings Toggle */}
        <section>
          <button
            className={cn(
              "w-full flex items-center justify-between p-4 bg-white rounded-2xl border transition-all duration-300 shadow-sm active:scale-[0.98]",
              showTitleSettings ? "border-[var(--color-accent)] ring-1 ring-[var(--color-accent)]" : "border-[var(--color-border)] hover:border-[var(--color-accent)]/50"
            )}
            onClick={() => setShowTitleSettings(!showTitleSettings)}
          >
            <div className="flex items-center gap-3">
              <div className={cn(
                "w-10 h-10 rounded-full flex items-center justify-center transition-colors",
                showTitleSettings ? "bg-[var(--color-accent)] text-white" : "bg-[var(--color-bg)] text-[var(--color-accent)]"
              )}>
                <Type className="w-5 h-5" />
              </div>
              <div className="text-left">
                <span className="block text-sm font-display italic font-bold text-[var(--color-text)] tracking-tight">Title Settings</span>
                <span className="block text-[10px] text-[var(--color-text-muted)] font-display uppercase tracking-widest">
                  {titleSettings.text ? titleSettings.text : "No title set"}
                </span>
              </div>
            </div>
            <div className="text-[var(--color-text-muted)]">
              {showTitleSettings ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
            </div>
          </button>

          <AnimatePresence>
            {showTitleSettings && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="mt-2 p-4 bg-white rounded-xl border border-[var(--color-border)] space-y-4 overflow-hidden shadow-sm"
              >
                <div>
                  <label className="text-xs font-medium text-[var(--color-text-muted)] block mb-1.5">タイトルテキスト</label>
                  <input
                    type="text"
                    placeholder="Vlogのタイトルを入力..."
                    value={titleSettings.text}
                    onChange={(e) => setTitleSettings({ ...titleSettings, text: e.target.value })}
                    className="w-full bg-[var(--color-bg)] border border-[var(--color-border)] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[var(--color-accent)] focus:ring-1 focus:ring-[var(--color-accent)] transition-all placeholder:text-[var(--color-text-muted)]/50"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[var(--color-text-muted)] block mb-1.5">スタイル</label>
                  <div className="grid grid-cols-3 gap-2">
                    {TEXT_STYLES.map((style) => (
                      <button
                        key={style.value}
                        onClick={() => setTitleSettings({ ...titleSettings, style: style.value })}
                        className={`text-xs py-2 rounded-lg border transition-all duration-200 ${titleSettings.style === style.value
                          ? "bg-[var(--color-text)] border-[var(--color-text)] text-white shadow-md transform scale-105"
                          : "bg-white border-[var(--color-border)] text-[var(--color-text)] hover:bg-[var(--color-bg)]"
                          }`}
                      >
                        {style.label}
                      </button>
                    ))}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* Clip List */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display italic text-lg text-[var(--color-text)]">Clips <span className="font-display not-italic text-sm text-[var(--color-text-muted)] ml-1">({clips.length})</span></h2>
          </div>

          {uploadError && (
            <div role="alert" className="p-3 bg-red-50 text-red-600 rounded-2xl flex items-start gap-2 border border-red-100">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <p className="flex-1 text-[11px] font-bold leading-snug">{uploadError}</p>
              <button onClick={() => setUploadError(null)} aria-label="閉じる" className="shrink-0">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <ClipTimeline
            clips={clips}
            onUpdate={handleUpdateClip}
            onRemove={handleRemoveClip}
            onReorder={handleReorderClips}
          />

          {/* Empty State */}
          {clips.length === 0 && (
            <div className="text-center py-12 border-2 border-dashed border-[var(--color-border)] rounded-2xl bg-white/50">
              <div className="w-12 h-12 bg-[var(--color-bg)] rounded-full flex items-center justify-center mx-auto mb-3 text-[var(--color-text-muted)]">
                <Plus className="w-6 h-6" />
              </div>
              <p className="text-[var(--color-text)] font-medium text-sm mb-1">クリップがありません</p>
              <p className="text-xs text-[var(--color-text-muted)]">右下の「＋」から動画を追加してください</p>
            </div>
          )}
        </section>
      </main>

      {/* Floating Action Button for Upload */}
      <div className="fixed bottom-6 right-6 z-20">
        <div className="relative group">
          <VideoUploader
            onUpload={handleUpload}
            className="absolute inset-0 opacity-0 cursor-pointer w-16 h-16 z-10"
          />
          <div className="w-16 h-16 bg-[var(--color-accent)] rounded-full shadow-xl shadow-[var(--color-accent)]/30 flex items-center justify-center text-white group-hover:scale-105 group-active:scale-95 transition-all duration-300">
            <Plus className="w-8 h-8" />
          </div>
        </div>
      </div>
    </div>
  );
}
