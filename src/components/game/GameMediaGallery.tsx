import { useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";
import { Button, Card, CardBody, Skeleton } from "@heroui/react";
import {
  ArrowsOutSimple,
  CaretLeft,
  CaretRight,
  CornersIn,
  CornersOut,
  FilmStrip,
  Image as ImageIcon,
  Pause,
  Play,
  SpeakerHigh,
  SpeakerLow,
  SpeakerSlash,
  X,
} from "@phosphor-icons/react";
import type { GameMovie, GameScreenshot } from "@/types/gmcl";
import { useTranslation } from "@/lib/i18n";

interface GameMediaGalleryProps {
  title: string;
  screenshots?: GameScreenshot[];
  movies?: GameMovie[];
  loading?: boolean;
}

type MediaFilter = "all" | "videos" | "photos";

type MediaItem =
  | { kind: "movie"; key: string; movie: GameMovie }
  | { kind: "screenshot"; key: string; screenshot: GameScreenshot };

const VOLUME_STORAGE_KEY = "gmcl-video-volume";
const MUTED_STORAGE_KEY = "gmcl-video-muted";

function readInitialVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_STORAGE_KEY);
    if (raw === null) return 0.5;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) return parsed;
  } catch {
    // ignore storage errors
  }
  return 0.5;
}

function readInitialMuted(): boolean {
  try {
    return localStorage.getItem(MUTED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function formatMediaTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function SteamVideoPlayer({ movie }: { movie: GameMovie }) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const directSrc = movie.mp4Url || movie.webmUrl;

  const [hasStarted, setHasStarted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState<number>(readInitialVolume);
  const [muted, setMuted] = useState<boolean>(readInitialMuted);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const prevVolumeRef = useRef<number>(volume > 0 ? volume : 0.5);

  useEffect(() => {
    setHasStarted(false);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [movie.id]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !hasStarted) return;

    video.volume = volume;
    video.muted = muted;

    // Préférer le streaming adaptatif HLS (démarrage quasi instantané) avant le MP4 progressif lourd
    if (movie.hlsUrl) {
      if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = movie.hlsUrl;
        void video.play().catch(() => {});
        return;
      }
      if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          startLevel: -1,
          capLevelToPlayerSize: true,
        });
        hls.loadSource(movie.hlsUrl);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          void video.play().catch(() => {});
        });
        return () => {
          hls.destroy();
        };
      }
    }

    if (directSrc) {
      video.src = directSrc;
      void video.play().catch(() => {});
    }
  }, [hasStarted, directSrc, movie.hlsUrl, movie.id]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = muted;
    try {
      localStorage.setItem(VOLUME_STORAGE_KEY, String(volume));
      localStorage.setItem(MUTED_STORAGE_KEY, muted ? "1" : "0");
    } catch {
      // ignore storage errors
    }
  }, [volume, muted]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const togglePlay = () => {
    if (!hasStarted) {
      setHasStarted(true);
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    if (video.paused || video.ended) {
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
  };

  const handleSeek = (value: number) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(value)) return;
    video.currentTime = value;
    setCurrentTime(value);
  };

  const handleVolumeChange = (next: number) => {
    const clamped = Math.max(0, Math.min(1, next));
    setVolume(clamped);
    if (clamped > 0) {
      prevVolumeRef.current = clamped;
      if (muted) setMuted(false);
    } else {
      setMuted(true);
    }
  };

  const toggleMute = () => {
    if (muted || volume === 0) {
      const restored = prevVolumeRef.current > 0 ? prevVolumeRef.current : 0.5;
      setVolume(restored);
      setMuted(false);
    } else {
      prevVolumeRef.current = volume;
      setMuted(true);
    }
  };

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void el.requestFullscreen().catch(() => {});
    }
  };

  const effectiveVolume = muted ? 0 : volume;
  const VolumeIcon =
    muted || effectiveVolume === 0
      ? SpeakerSlash
      : effectiveVolume < 0.5
        ? SpeakerLow
        : SpeakerHigh;
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div ref={containerRef} className="relative w-full h-full bg-black select-none">
      <video
        ref={videoRef}
        key={movie.id}
        playsInline
        preload="none"
        poster={movie.thumbnailUrl || undefined}
        onClick={togglePlay}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          setDuration(e.currentTarget.duration || 0);
          e.currentTarget.volume = volume;
          e.currentTarget.muted = muted;
        }}
        onDurationChange={(e) => setDuration(e.currentTarget.duration || 0)}
        className="w-full h-full object-contain bg-black cursor-pointer"
      />

      {/* Bouton lecture central quand la vidéo est en pause */}
      {!isPlaying && (
        <button
          type="button"
          onClick={togglePlay}
          aria-label={t("media.playVideo")}
          className="absolute inset-0 m-auto w-14 h-14 rounded-full bg-black/70 hover:bg-black/85 border border-white/25 text-white flex items-center justify-center shadow-xl backdrop-blur-md transition-transform hover:scale-105"
        >
          <Play size={24} weight="fill" className="translate-x-[1px]" />
        </button>
      )}

      {/* Barre de contrôle personnalisée avec volume toujours accessible */}
      <div
        className={`absolute inset-x-0 bottom-0 px-3 pt-8 pb-2.5 bg-gradient-to-t from-black/90 via-black/55 to-transparent transition-opacity duration-200 ${
          isPlaying ? "opacity-0 group-hover:opacity-100 focus-within:opacity-100" : "opacity-100"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Barre de progression */}
        <div className="relative w-full h-3 flex items-center mb-1.5">
          <div className="w-full h-1 rounded-full bg-white/25 overflow-hidden">
            <div
              className="h-full bg-primary rounded-full"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <input
            type="range"
            min={0}
            max={duration || 1}
            step={0.1}
            value={Math.min(currentTime, duration || 1)}
            onChange={(e) => handleSeek(Number(e.target.value))}
            aria-label={t("media.videoPos")}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
        </div>

        <div className="flex items-center justify-between gap-3 text-white">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? "Pause" : "Lecture"}
              className="w-7 h-7 rounded-md hover:bg-white/15 flex items-center justify-center transition-colors shrink-0"
            >
              {isPlaying ? <Pause size={16} weight="fill" /> : <Play size={16} weight="fill" />}
            </button>

            <span className="text-[11px] font-mono tabular-nums text-white/85 shrink-0">
              {formatMediaTime(currentTime)} / {formatMediaTime(duration)}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Contrôle du volume toujours visible */}
            <div className="flex items-center gap-1.5 bg-white/10 hover:bg-white/15 rounded-full pl-1.5 pr-2.5 py-1 transition-colors">
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted || effectiveVolume === 0 ? t("media.unmute") : t("media.mute")}
                className="w-5 h-5 flex items-center justify-center text-white"
              >
                <VolumeIcon size={15} weight="fill" />
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={effectiveVolume}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                aria-label="Volume"
                title={`Volume : ${Math.round(effectiveVolume * 100)} %`}
                className="w-20 h-1 accent-primary cursor-pointer"
              />
              <span className="text-[10px] font-mono tabular-nums text-white/80 w-7 text-right">
                {Math.round(effectiveVolume * 100)}%
              </span>
            </div>

            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? t("media.exitFullscreen") : t("media.fullscreen")}
              className="w-7 h-7 rounded-md hover:bg-white/15 flex items-center justify-center transition-colors shrink-0"
            >
              {isFullscreen ? (
                <CornersIn size={16} weight="bold" />
              ) : (
                <CornersOut size={16} weight="bold" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function YouTubeVideoPlayer({ movie }: { movie: GameMovie }) {
  const { t } = useTranslation();
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    setPlaying(false);
  }, [movie.id, movie.youtubeId]);

  if (playing && movie.youtubeId) {
    return (
      <iframe
        key={movie.id}
        src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(
          movie.youtubeId
        )}?autoplay=1&rel=0`}
        title={movie.name}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
        allowFullScreen
        className="w-full h-full border-0 bg-black"
      />
    );
  }

  return (
    <div
      className="relative w-full h-full bg-black select-none cursor-pointer"
      onClick={() => setPlaying(true)}
    >
      {movie.thumbnailUrl && (
        <img
          src={movie.thumbnailUrl}
          alt={movie.name}
          className="w-full h-full object-cover"
          loading="lazy"
        />
      )}
      <div className="absolute inset-0 bg-black/25 group-hover:bg-black/15 transition-colors" />
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setPlaying(true);
        }}
        aria-label={t("media.playVideo")}
        className="absolute inset-0 m-auto w-14 h-14 rounded-full bg-black/70 hover:bg-black/85 border border-white/25 text-white flex items-center justify-center shadow-xl backdrop-blur-md transition-transform hover:scale-105"
      >
        <Play size={24} weight="fill" className="translate-x-[1px]" />
      </button>
    </div>
  );
}

export function GameMediaGallery({
  title,
  screenshots,
  movies,
  loading = false,
}: GameMediaGalleryProps) {
  const { t } = useTranslation();
  const movieCount = movies?.length ?? 0;
  const screenshotCount = screenshots?.length ?? 0;

  const [filter, setFilter] = useState<MediaFilter>("all");
  const [activeIndex, setActiveIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const thumbRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const thumbStripRef = useRef<HTMLDivElement | null>(null);

  const allItems = useMemo<MediaItem[]>(() => {
    const movieItems: MediaItem[] = (movies ?? []).map((movie) => ({
      kind: "movie",
      key: `movie-${movie.id}`,
      movie,
    }));
    const shotItems: MediaItem[] = (screenshots ?? []).map((screenshot) => ({
      kind: "screenshot",
      key: `shot-${screenshot.id}`,
      screenshot,
    }));
    return [...movieItems, ...shotItems];
  }, [movies, screenshots]);

  const items = useMemo<MediaItem[]>(() => {
    if (filter === "videos") return allItems.filter((i) => i.kind === "movie");
    if (filter === "photos") return allItems.filter((i) => i.kind === "screenshot");
    return allItems;
  }, [allItems, filter]);

  useEffect(() => {
    setFilter("all");
    setActiveIndex(0);
    setLightboxOpen(false);
  }, [title]);

  useEffect(() => {
    if (filter === "videos" && movieCount === 0) setFilter("all");
    if (filter === "photos" && screenshotCount === 0) setFilter("all");
  }, [filter, movieCount, screenshotCount]);

  useEffect(() => {
    if (activeIndex >= items.length && items.length > 0) {
      setActiveIndex(0);
    }
  }, [activeIndex, items.length]);

  useEffect(() => {
    const strip = thumbStripRef.current;
    const el = thumbRefs.current[activeIndex];
    if (!strip || !el) return;
    const targetLeft = el.offsetLeft - (strip.clientWidth - el.offsetWidth) / 2;
    strip.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: "smooth",
    });
  }, [activeIndex, filter]);

  const handleSelectFilter = (next: MediaFilter) => {
    setFilter(next);
    setActiveIndex(0);
    setLightboxOpen(false);
  };

  const total = items.length;
  const activeItem = items[activeIndex];
  const screenshotIndices = useMemo(
    () =>
      items
        .map((item, idx) => (item.kind === "screenshot" ? idx : -1))
        .filter((idx) => idx >= 0),
    [items]
  );

  const goPrev = () => {
    if (total <= 1) return;
    setActiveIndex((prev) => (prev - 1 + total) % total);
  };

  const goNext = () => {
    if (total <= 1) return;
    setActiveIndex((prev) => (prev + 1) % total);
  };

  const goPrevScreenshot = () => {
    if (screenshotIndices.length <= 1) return;
    const pos = screenshotIndices.indexOf(activeIndex);
    const nextPos = (pos - 1 + screenshotIndices.length) % screenshotIndices.length;
    setActiveIndex(screenshotIndices[nextPos]);
  };

  const goNextScreenshot = () => {
    if (screenshotIndices.length <= 1) return;
    const pos = screenshotIndices.indexOf(activeIndex);
    const nextPos = (pos + 1) % screenshotIndices.length;
    setActiveIndex(screenshotIndices[nextPos]);
  };

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxOpen(false);
      else if (e.key === "ArrowLeft") goPrevScreenshot();
      else if (e.key === "ArrowRight") goNextScreenshot();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxOpen, activeIndex, screenshotIndices]);

  if (loading && allItems.length === 0) {
    return (
      <Card shadow="none" className="surface-card">
        <CardBody className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <Skeleton className="h-4 w-36 rounded-md" />
            <Skeleton className="h-4 w-20 rounded-md" />
          </div>
          <Skeleton className="w-full aspect-video rounded-xl" />
          <div className="flex gap-2 overflow-hidden">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="w-28 aspect-video rounded-lg shrink-0" />
            ))}
          </div>
        </CardBody>
      </Card>
    );
  }

  if (allItems.length === 0 || !activeItem) return null;

  return (
    <>
      <Card shadow="none" className="surface-card">
        <CardBody className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold mr-1">{t("media.title")}</h2>

              {movieCount > 0 && screenshotCount > 0 && (
                <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-content2/90">
                  <button
                    type="button"
                    onClick={() => handleSelectFilter("all")}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                      filter === "all"
                        ? "bg-primary text-primary-foreground"
                        : "text-default-500 hover:text-foreground"
                    }`}
                  >
                    {t("media.all", { count: allItems.length })}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectFilter("videos")}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                      filter === "videos"
                        ? "bg-primary text-primary-foreground"
                        : "text-default-500 hover:text-foreground"
                    }`}
                  >
                    <FilmStrip
                      weight="fill"
                      size={12}
                      className={filter === "videos" ? "text-primary-foreground" : "accent-icon"}
                    />
                    {t("media.videos", { count: movieCount })}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectFilter("photos")}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                      filter === "photos"
                        ? "bg-primary text-primary-foreground"
                        : "text-default-500 hover:text-foreground"
                    }`}
                  >
                    <ImageIcon
                      weight="fill"
                      size={12}
                      className={filter === "photos" ? "text-primary-foreground" : "accent-icon"}
                    />
                    {t("media.photos", { count: screenshotCount })}
                  </button>
                </div>
              )}

              {(movieCount === 0 || screenshotCount === 0) && (
                <span className="text-[11px] text-default-500 inline-flex items-center gap-1">
                  {movieCount > 0 ? (
                    <>
                      <FilmStrip weight="fill" size={13} className="accent-icon" />
                      {movieCount} {movieCount > 1 ? t("media.videoPlural") : t("media.videoSingular")}
                    </>
                  ) : (
                    <>
                      <ImageIcon weight="fill" size={13} className="accent-icon" />
                      {screenshotCount} {screenshotCount > 1 ? t("media.photoPlural") : t("media.photoSingular")}
                    </>
                  )}
                </span>
              )}
            </div>

            <span className="text-[11px] font-mono tabular-nums text-default-500">
              {activeIndex + 1} / {total}
            </span>
          </div>

          {/* Scène principale 16:9 */}
          <div className="group relative w-full aspect-video rounded-xl overflow-hidden bg-black/90 border border-white/10">
            {activeItem.kind === "movie" ? (
              <>
                {activeItem.movie.youtubeId &&
                !activeItem.movie.hlsUrl &&
                !activeItem.movie.mp4Url &&
                !activeItem.movie.webmUrl ? (
                  <YouTubeVideoPlayer movie={activeItem.movie} />
                ) : (
                  <SteamVideoPlayer movie={activeItem.movie} />
                )}
                <div className="pointer-events-none absolute top-2.5 left-2.5 max-w-[75%] px-2.5 py-1 rounded-lg bg-black/65 backdrop-blur-md text-[11px] font-medium text-white truncate">
                  {activeItem.movie.name}
                </div>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                className="relative w-full h-full block cursor-zoom-in focus:outline-none"
                aria-label={`Agrandir la capture ${activeIndex + 1} de ${title}`}
              >
                <img
                  src={activeItem.screenshot.fullUrl}
                  alt={`${title} - capture ${activeIndex + 1}`}
                  decoding="async"
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.01]"
                />
                <span className="absolute top-2.5 right-2.5 p-1.5 rounded-lg bg-black/60 backdrop-blur-md text-white opacity-0 group-hover:opacity-100 transition-opacity">
                  <ArrowsOutSimple size={15} weight="bold" />
                </span>
              </button>
            )}

            {total > 1 && (
              <>
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label={t("media.prev")}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/60 hover:bg-black/80 text-white backdrop-blur-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <CaretLeft size={16} weight="bold" />
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  aria-label={t("media.next")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/60 hover:bg-black/80 text-white backdrop-blur-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <CaretRight size={16} weight="bold" />
                </button>
              </>
            )}
          </div>

          {/* Bande de miniatures */}
          {total > 1 && (
            <div
              ref={thumbStripRef}
              className="flex items-center gap-2 overflow-x-auto p-1"
            >
              {items.map((item, idx) => {
                const isActive = idx === activeIndex;
                const thumbSrc =
                  item.kind === "movie"
                    ? item.movie.thumbnailUrl
                    : item.screenshot.thumbnailUrl || item.screenshot.fullUrl;
                return (
                  <button
                    key={item.key}
                    ref={(el) => {
                      thumbRefs.current[idx] = el;
                    }}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    aria-label={
                      item.kind === "movie"
                        ? `Lire ${item.movie.name}`
                        : `Voir capture ${idx + 1}`
                    }
                    className={`relative w-28 sm:w-32 aspect-video rounded-lg overflow-hidden shrink-0 bg-content2 transition-all focus:outline-none ${
                      isActive
                        ? "ring-2 ring-primary opacity-100"
                        : "opacity-60 hover:opacity-95 ring-1 ring-white/10"
                    }`}
                  >
                    {thumbSrc && (
                      <img
                        src={thumbSrc}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover"
                      />
                    )}
                    {item.kind === "movie" && (
                      <span className="absolute inset-0 flex items-center justify-center bg-black/30">
                        <span className="w-7 h-7 rounded-full bg-black/75 border border-white/25 text-white flex items-center justify-center shadow-md">
                          <Play size={13} weight="fill" className="translate-x-[1px]" />
                        </span>
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </CardBody>
      </Card>

      {/* Lightbox plein écran pour les captures */}
      {lightboxOpen && activeItem.kind === "screenshot" && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Capture plein écran - ${title}`}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4 sm:p-8"
          onClick={() => setLightboxOpen(false)}
        >
          <div
            className="relative max-w-6xl w-full flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-center justify-between text-white/80 text-xs">
              <span className="font-medium truncate">
                {title} · {activeIndex + 1} / {total}
              </span>
              <Button
                isIconOnly
                size="sm"
                variant="flat"
                aria-label={t("common.close")}
                className="bg-white/10 text-white hover:bg-white/20"
                onPress={() => setLightboxOpen(false)}
              >
                <X size={16} weight="bold" />
              </Button>
            </div>

            <div className="relative w-full flex items-center justify-center">
              <img
                src={activeItem.screenshot.fullUrl}
                alt={`${title} - capture ${activeIndex + 1}`}
                className="max-h-[82vh] max-w-full rounded-xl object-contain shadow-2xl"
              />
              {screenshotIndices.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={goPrevScreenshot}
                    aria-label={t("media.prevShot")}
                    className="absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/65 hover:bg-black/85 text-white flex items-center justify-center"
                  >
                    <CaretLeft size={20} weight="bold" />
                  </button>
                  <button
                    type="button"
                    onClick={goNextScreenshot}
                    aria-label={t("media.nextShot")}
                    className="absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/65 hover:bg-black/85 text-white flex items-center justify-center"
                  >
                    <CaretRight size={20} weight="bold" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
