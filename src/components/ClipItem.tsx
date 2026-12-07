import React, { useState, useRef, useEffect } from "react";
import { VideoClip } from "@/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatTime } from "@/lib/utils";
import { drawVideoCover, seekVideo } from "@/lib/videoCanvas";
import { Trash2, Play, Pause, ImageIcon } from "lucide-react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

interface ClipItemProps {
  clip: VideoClip;
  index: number;
  onUpdate: (id: string, updates: Partial<VideoClip>) => void;
  onRemove: (id: string) => void;
}

const THUMBNAIL_SIZE = 192;

export function ClipItem({ clip, index, onUpdate, onRemove }: ClipItemProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [thumbnail, setThumbnail] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: clip.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 50 : 0,
    opacity: isDragging ? 0.5 : 1,
  };

  // サムネイル生成（スライダー操作中は作り直さず、止まってから 250ms 後に作る）
  useEffect(() => {
    let cancelled = false;
    const video = document.createElement("video");
    const url = URL.createObjectURL(clip.file);
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";

    const timer = setTimeout(async () => {
      const loaded = await new Promise<boolean>((resolve) => {
        video.addEventListener("loadeddata", () => resolve(true), { once: true });
        video.addEventListener("error", () => resolve(false), { once: true });
        video.src = url;
        video.load(); // iOS Safari 等への明示的なロード指示
      });
      if (cancelled || !loaded) return;

      // 0:00 は真っ黒なことが多いため、0.05秒ほどずらして抽出
      await seekVideo(video, Math.min(clip.startTime + 0.05, Math.max(0, clip.duration - 0.01)), 1500);
      if (cancelled) return;

      // 正方形のサムネイル枠に合わせて中央を切り抜く（縦動画が潰れないように）
      const canvas = document.createElement("canvas");
      canvas.width = THUMBNAIL_SIZE;
      canvas.height = THUMBNAIL_SIZE;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      drawVideoCover(ctx, video, canvas.width, canvas.height);
      setThumbnail(canvas.toDataURL("image/jpeg", 0.7));
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
    };
  }, [clip.file, clip.startTime, clip.duration]);

  // 個別プレビュー用の URL は最初に再生したときに作り、不要になったら破棄する
  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const handlePlayPreview = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!previewUrl) setPreviewUrl(URL.createObjectURL(clip.file));
    if (isPlaying) videoRef.current?.pause();
    setIsPlaying(!isPlaying);
  };

  useEffect(() => {
    const video = videoRef.current;
    if (!isPlaying || !video) return;
    video.currentTime = clip.startTime;
    video.play().catch(console.error);
    const timer = setTimeout(() => setIsPlaying(false), clip.clipDuration * 1000);
    return () => clearTimeout(timer);
  }, [isPlaying, previewUrl, clip.startTime, clip.clipDuration]);

  return (
    <div ref={setNodeRef} style={style}>
      <Card
        {...attributes}
        {...listeners}
        className="p-3 flex gap-3 items-center bg-white border-[var(--color-border)] overflow-hidden shadow-sm hover:shadow-md transition-shadow relative group cursor-default active:cursor-grabbing"
      >
        {/* Thumbnail / Preview - Fixed width for mobile */}
        <div className="relative w-24 h-24 md:w-32 md:h-24 bg-gray-900 rounded-lg overflow-hidden shrink-0 group border border-[var(--color-border)]">
          {isPlaying && previewUrl ? (
            <video
              ref={videoRef}
              src={previewUrl}
              className="w-full h-full object-cover"
              muted
              playsInline
              onEnded={() => setIsPlaying(false)}
            />
          ) : thumbnail ? (
            <img src={thumbnail} className="w-full h-full object-cover" alt="thumbnail" />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-gray-800">
              <ImageIcon className="w-6 h-6 text-white/10" />
            </div>
          )}

          <div className="absolute inset-0 flex items-center justify-center bg-black/10 group-hover:bg-black/30 transition-colors">
            <button
              className="p-1.5 bg-white/90 rounded-full text-[var(--color-text)] backdrop-blur-sm active:scale-95 transition-transform shadow-lg hover:bg-white"
              onClick={handlePlayPreview}
            >
              {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
            </button>
          </div>
          <div className="absolute top-1 left-1 bg-[var(--color-text)] text-white text-[10px] font-display font-bold px-2 py-0.5 rounded shadow-sm">
            #{index + 1}
          </div>
        </div>

        {/* Controls */}
        <div className="flex-1 min-w-0 flex flex-col justify-between h-24 py-0.5">
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-medium text-xs truncate text-[var(--color-text)] opacity-80" title={clip.file.name}>
              {clip.file.name}
            </h3>
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7 -mr-1 text-[var(--color-text-muted)] hover:text-red-500 hover:bg-red-50 shrink-0"
              onClick={(e) => {
                e.stopPropagation();
                onRemove(clip.id);
              }}
            >
              <Trash2 className="w-4 h-4" />
            </Button>
          </div>

          {/* Timeline Slider */}
          <div className="space-y-1.5 mt-auto">
            <div className="flex justify-between items-center text-[9px] text-[var(--color-text-muted)] font-display">
              <span className="bg-[#f0f0ee] px-2 py-0.5 rounded-full border border-[var(--color-border)] font-bold text-[var(--color-accent)]">
                {formatTime(clip.startTime)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(0, clip.duration - clip.clipDuration)}
              step={0.1}
              value={clip.startTime}
              onChange={(e) => onUpdate(clip.id, { startTime: parseFloat(e.target.value) })}
              onPointerDown={(e) => e.stopPropagation()}
              className="w-full accent-[var(--color-accent)] h-1 bg-[var(--color-border)] rounded-full appearance-none cursor-pointer touch-none"
            />
          </div>
        </div>
      </Card>
    </div>
  );
}
