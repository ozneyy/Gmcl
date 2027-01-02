import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Button, Progress, Skeleton, Tooltip } from "@heroui/react";
import {
  ArrowRight,
  ArrowSquareOut,
  DownloadSimple,
  FolderSimplePlus,
  Pause,
  Play,
  Stop,
} from "@phosphor-icons/react";
import { useHomeData, type HomeCatalogTab } from "@/hooks/useHomeData";
import { useAppStore } from "@/stores/useAppStore";
import { useUiStore } from "@/stores/useUiStore";
import { SourceBadge } from "@/components/ui/SourceBadge";
import {
  getSteamCoverFallbacks,
  getSteamHeroFallbacks,
  resolveHashedSteamCover,
  steamLogoUrl,
} from "@/services/catalogApi";
import {
  getFreeToPlayDownloadUrl,
  getFreeToPlayStoreLabel,
  isGameFreeToPlay,
  openExternalUrl,
} from "@/lib/freeToPlay";
import {
  formatBytes,
  formatEta,
  formatPlaytime,
  formatRelativeDate,
  formatSpeed,
} from "@/lib/format";
import { useTranslation } from "@/lib/i18n";
import { EASE_OUT, HOVER_CARD, SPRING_SNAPPY, TAP_CARD } from "@/lib/motion";
import type { Game } from "@/types/gmcl";

function CinemaBackdropImage({
  game,
  className = "",
}: {
  game: Game;
  className?: string;
}) {
  const fallbacks = useMemo(() => getSteamHeroFallbacks(game), [game]);
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    setIdx(0);
  }, [game.id, game.heroUrl, game.coverUrl]);

  const src = fallbacks[idx];
  if (!src) return null;

  return (
    <img
      src={src}
      alt={game.title}
      loading="lazy"
      onError={() => {
        if (idx + 1 < fallbacks.length) setIdx((prev) => prev + 1);
      }}
      className={className}
    />
  );
}

function CinemaPosterImage({
  game,
  className = "",
}: {
  game: Game;
  className?: string;
}) {
  const patchCatalogGame = useAppStore((s) => s.patchCatalogGame);
  const fallbacks = useMemo(
    () => getSteamCoverFallbacks(game.steamAppId, game.coverUrl),
    [game.steamAppId, game.coverUrl]
  );
  const [idx, setIdx] = useState(0);
  const [hashedCover, setHashedCover] = useState<string | null>(null);
  const [resolvedTried, setResolvedTried] = useState(false);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setIdx(0);
    setHashedCover(null);
    setResolvedTried(false);
    setImgError(false);
  }, [game.id, game.coverUrl]);

  const src = hashedCover ?? fallbacks[idx] ?? "";

  const handleError = () => {
    if (!hashedCover && idx + 1 < fallbacks.length) {
      setIdx((prev) => prev + 1);
      return;
    }
    if (!resolvedTried && game.steamAppId > 0) {
      setResolvedTried(true);
      void resolveHashedSteamCover(game.steamAppId).then((url) => {
        if (url && url !== src) {
          setHashedCover(url);
          patchCatalogGame(game.id, { coverUrl: url });
        } else {
          setImgError(true);
        }
      });
      return;
    }
    setImgError(true);
  };

  if (!src || imgError) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-content2 p-3 text-center text-xs text-default-500">
        {game.title}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={game.title}
      loading="lazy"
      decoding="async"
      onError={handleError}
      className={className}
    />
  );
}

function HeroTitleOrLogo({ game }: { game: Game }) {
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    setLogoFailed(false);
  }, [game.id, game.steamAppId, game.logoUrl]);

  const logoSrc = game.logoUrl || (game.steamAppId > 0 ? steamLogoUrl(game.steamAppId) : "");
  const canTryLogo = Boolean(logoSrc) && !logoFailed;

  if (canTryLogo) {
    return (
      <img
        src={logoSrc}
        alt={game.title}
        onError={() => setLogoFailed(true)}
        className="max-h-20 sm:max-h-24 max-w-[300px] sm:max-w-[360px] w-auto object-contain object-left drop-shadow-[0_4px_20px_rgba(0,0,0,0.65)]"
      />
    );
  }

  return (
    <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-white leading-[1.05] drop-shadow-[0_2px_12px_rgba(0,0,0,0.5)]">
      {game.title}
    </h1>
  );
}

type ResumeFilter = "recent" | "favorites";

export function HomeCinema() {
  const { t, locale } = useTranslation();
  const { dimFreeToPlay, dimUnavailable } = useUiStore();
  const {
    heroGame,
    isRunning,
    runningGameId,
    installedGames,
    favoriteGames,
    primaryDownload,
    queuedDownloads,
    dlProgress,
    catalogTab,
    setCatalogTab,
    catalogGames,
    catalogLoading,
    availabilityMap,
    hasSyncedSources,
    launchGame,
    stopGame,
    openGame,
    navigate,
    togglePauseDownload,
    openReleasesModal,
    setAddGameModalOpen,
  } = useHomeData(12);

  const [selectedHeroId, setSelectedHeroId] = useState<string | null>(null);
  const [resumeFilter, setResumeFilter] = useState<ResumeFilter>("recent");

  // Si la bibliothèque est vide, on met en avant le 1er jeu du catalogue dans le Hero
  const isDiscoveryHero = installedGames.length === 0 && !heroGame;
  const stageCandidates = useMemo(() => {
    if (installedGames.length > 0) return installedGames.slice(0, 5);
    return catalogGames.slice(0, 5);
  }, [installedGames, catalogGames]);

  const activeHero = useMemo(() => {
    if (selectedHeroId) {
      const found = stageCandidates.find((g) => g.id === selectedHeroId);
      if (found) return found;
    }
    if (heroGame) return heroGame;
    return catalogGames[0] ?? null;
  }, [selectedHeroId, stageCandidates, heroGame, catalogGames]);

  const activeHeroIsRunning = Boolean(
    activeHero && runningGameId && activeHero.id === runningGameId
  );
  const activeHeroF2PUrl = activeHero ? getFreeToPlayDownloadUrl(activeHero) : null;
  const activeHeroStoreLabel = activeHero
    ? getFreeToPlayStoreLabel(activeHero)
    : null;

  const heroFallbacks = useMemo(
    () => (activeHero ? getSteamHeroFallbacks(activeHero) : []),
    [activeHero]
  );
  const [heroImgIdx, setHeroImgIdx] = useState(0);

  useEffect(() => {
    setHeroImgIdx(0);
  }, [activeHero?.id]);

  const activeHeroImage = heroFallbacks[heroImgIdx] ?? "";

  const resumeGames = useMemo(() => {
    if (resumeFilter === "favorites" && favoriteGames.length > 0) {
      return favoriteGames.slice(0, 4);
    }
    return installedGames.slice(0, 4);
  }, [resumeFilter, favoriteGames, installedGames]);

  const tabs: Array<{ key: HomeCatalogTab; label: string }> = [
    { key: "trending", label: t("home.catalog.trending") },
    { key: "recent", label: t("home.catalog.recent") },
    { key: "popular", label: t("home.catalog.popular") },
  ];

  return (
    <div className="space-y-10 pb-12">
      {/* 1. Cinema Stage — Hero pleine largeur */}
      {activeHero ? (
        <section className="relative w-full min-h-[395px] sm:min-h-[435px] rounded-2xl overflow-hidden flex items-end bg-black select-none">
          {/* Vrai crossfade superposé (sans flash noir) */}
          <AnimatePresence initial={false}>
            {activeHeroImage && (
              <motion.img
                key={`${activeHero.id}-${heroImgIdx}`}
                src={activeHeroImage}
                alt={activeHero.title}
                initial={{ opacity: 0, scale: 1.02 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.45, ease: "easeOut" }}
                onError={() => {
                  if (heroImgIdx + 1 < heroFallbacks.length) {
                    setHeroImgIdx((prev) => prev + 1);
                  }
                }}
                className="absolute inset-0 w-full h-full object-cover object-[center_22%]"
              />
            )}
          </AnimatePresence>

          {/* Scrim cinématographique multi-stop (garantit le contraste même sur fond jaune/blanc vif) */}
          <div
            aria-hidden
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                "linear-gradient(90deg, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.72) 34%, rgba(0,0,0,0.28) 62%, rgba(0,0,0,0.06) 100%)",
            }}
          />
          <div
            aria-hidden
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                "linear-gradient(0deg, rgba(0,0,0,0.86) 0%, rgba(0,0,0,0.42) 40%, rgba(0,0,0,0.12) 100%)",
            }}
          />

          {/* Raccourci discret d'import si la bibliothèque est encore vide */}
          {isDiscoveryHero && (
            <div className="absolute top-4 right-4 z-20">
              <Button
                size="sm"
                radius="full"
                variant="flat"
                className="bg-black/45 hover:bg-black/65 text-white/90 backdrop-blur-md text-xs font-medium"
                startContent={<FolderSimplePlus weight="bold" size="1em" />}
                onPress={() => setAddGameModalOpen(true, "launchers")}
              >
                {t("home.library.importGames")}
              </Button>
            </div>
          )}

          <div className="relative z-10 w-full p-6 sm:p-9 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <motion.div
              key={activeHero.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, ease: EASE_OUT }}
              className="space-y-3.5 max-w-2xl min-w-0"
            >
              <div className="flex flex-wrap items-center gap-2 text-xs text-white/75">
                <SourceBadge game={activeHero} size="xs" surface="cover" />
                {activeHeroIsRunning ? (
                  <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                    <span className="h-2 w-2 rounded-full bg-emerald-400" />
                    {t("home.hero.inSession")}
                  </span>
                ) : activeHero.installed ? (
                  <span>{formatRelativeDate(activeHero.lastPlayed, locale)}</span>
                ) : (
                  <span className="text-white/85 font-medium">
                    {t("home.catalog.trending")}
                  </span>
                )}
                {activeHero.genres.length > 0 && (
                  <>
                    <span className="opacity-40">·</span>
                    <span>{activeHero.genres.slice(0, 3).join(" / ")}</span>
                  </>
                )}
                {activeHero.playtimeMinutes > 0 && (
                  <>
                    <span className="opacity-40">·</span>
                    <span className="tabular-nums">
                      {formatPlaytime(activeHero.playtimeMinutes, locale)}
                    </span>
                  </>
                )}
              </div>

              <HeroTitleOrLogo game={activeHero} />

              {activeHero.description && (
                <p className="text-sm text-white/85 line-clamp-2 max-w-xl leading-relaxed">
                  {activeHero.description}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1.5">
                {activeHeroIsRunning ? (
                  <Button
                    color="danger"
                    variant="flat"
                    className="font-semibold px-4"
                    startContent={<Stop weight="fill" size="1.1em" />}
                    onPress={() => stopGame()}
                  >
                    {t("common.stop")}
                  </Button>
                ) : activeHero.installed ? (
                  <Button
                    color="primary"
                    className="font-semibold px-5"
                    startContent={
                      <Play
                        weight="fill"
                        size="1.15em"
                        className="text-primary-foreground"
                      />
                    }
                    onPress={() => launchGame(activeHero.id)}
                  >
                    {t("common.play")}
                  </Button>
                ) : activeHeroF2PUrl ? (
                  <Button
                    color="primary"
                    className="font-semibold px-5"
                    startContent={
                      <ArrowSquareOut
                        weight="bold"
                        size="1.15em"
                        className="text-primary-foreground"
                      />
                    }
                    onPress={() => openExternalUrl(activeHeroF2PUrl)}
                  >
                    {activeHeroStoreLabel
                      ? t("card.downloadOnStore", { store: activeHeroStoreLabel })
                      : t("common.download")}
                  </Button>
                ) : (
                  <Button
                    color="primary"
                    className="font-semibold px-5"
                    startContent={
                      <DownloadSimple
                        weight="fill"
                        size="1.15em"
                        className="text-primary-foreground"
                      />
                    }
                    onPress={() => openReleasesModal(activeHero.id)}
                  >
                    {t("common.download")}
                  </Button>
                )}

                <Button
                  variant="flat"
                  className="bg-content2/80 backdrop-blur-md font-medium"
                  onPress={() => openGame(activeHero.id)}
                >
                  {t("home.hero.gameDetails")}
                </Button>
              </div>
            </motion.div>

            {/* Filmstrip rapide façon PS5 / Apple TV+ */}
            {stageCandidates.length > 1 && (
              <div className="flex items-center gap-2 shrink-0">
                {stageCandidates.map((g) => {
                  const isSelected = g.id === activeHero.id;
                  return (
                    <Tooltip
                      key={g.id}
                      content={g.title}
                      size="sm"
                      delay={200}
                      closeDelay={0}
                    >
                      <motion.button
                        type="button"
                        aria-label={g.title}
                        whileHover={{ y: -2, scale: 1.04 }}
                        whileTap={{ scale: 0.94 }}
                        transition={SPRING_SNAPPY}
                        onClick={() => setSelectedHeroId(g.id)}
                        className={`relative w-16 h-10 sm:w-20 sm:h-12 rounded-lg overflow-hidden transition-opacity duration-200 focus:outline-none ${
                          isSelected
                            ? "ring-2 ring-white opacity-100 shadow-lg"
                            : "opacity-55 hover:opacity-95"
                        }`}
                      >
                        <CinemaBackdropImage
                          game={g}
                          className="w-full h-full object-cover"
                        />
                        {isSelected && (
                          <motion.span
                            layoutId="hero-filmstrip-indicator"
                            transition={SPRING_SNAPPY}
                            className="absolute inset-x-1.5 bottom-1 h-0.5 rounded-full bg-white/90"
                          />
                        )}
                      </motion.button>
                    </Tooltip>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      ) : (
        <Skeleton className="w-full h-[400px] rounded-2xl" />
      )}

      {/* Bandeau téléchargement : affiché uniquement s'il y a un téléchargement actif */}
      <AnimatePresence initial={false}>
        {primaryDownload && (
          <motion.section
            key="home-download-banner"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease: EASE_OUT }}
            className="surface-card flex flex-wrap items-center gap-4 px-4 py-3"
          >
          <img
            src={primaryDownload.coverUrl}
            alt={primaryDownload.gameTitle}
            className="w-9 h-12 rounded-lg object-cover shrink-0 bg-content2"
          />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-center justify-between gap-3 text-xs">
              <button
                type="button"
                onClick={() => openGame(primaryDownload.gameId)}
                className="font-semibold text-foreground hover:text-primary truncate transition-colors"
              >
                {primaryDownload.gameTitle}
              </button>
              <span className="text-default-500 font-mono tabular-nums shrink-0 text-[11px]">
                {primaryDownload.status === "extracting"
                  ? t("home.hero.extracting", {
                      progress: primaryDownload.extractProgress,
                    })
                  : primaryDownload.status === "paused"
                  ? t("sidebar.paused")
                  : `${formatSpeed(primaryDownload.speedBytesPerSec, locale)} · ETA ${formatEta(
                      primaryDownload.etaSeconds
                    )}`}
              </span>
            </div>
            <Progress
              size="sm"
              aria-label={t("sidebar.downloadProgress")}
              value={dlProgress}
              color={
                primaryDownload.status === "extracting"
                  ? "success"
                  : primaryDownload.status === "paused"
                  ? "warning"
                  : "primary"
              }
              classNames={{
                track: "bg-content3/70 h-1",
              }}
            />
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {primaryDownload.status !== "extracting" && (
              <Button
                isIconOnly
                size="sm"
                variant="flat"
                aria-label={
                  primaryDownload.status === "paused"
                    ? t("home.hero.resumeDownload")
                    : t("home.hero.pauseDownload")
                }
                className="bg-content2/80 hover:bg-content3 text-foreground"
                onPress={() => togglePauseDownload(primaryDownload.id)}
              >
                {primaryDownload.status === "paused" ? (
                  <Play weight="fill" size="1em" className="accent-icon" />
                ) : (
                  <Pause weight="fill" size="1em" className="accent-icon" />
                )}
              </Button>
            )}
            <Button
              size="sm"
              variant="flat"
              className="surface-subcard h-8 px-2.5 text-xs font-mono tabular-nums text-default-500 hover:text-foreground"
              onPress={() => navigate("downloads")}
            >
              {queuedDownloads.length > 0
                ? `+${queuedDownloads.length}`
                : t("home.hero.queue")}
            </Button>
          </div>
        </motion.section>
        )}
      </AnimatePresence>

      {/* 2. Reprendre — Cartes paysages 16:9 */}
      {resumeGames.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div className="flex items-baseline gap-5">
              <h2 className="text-lg font-semibold tracking-tight text-foreground">
                {t("home.library.title")}
              </h2>

              {favoriteGames.length > 0 && (
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => setResumeFilter("recent")}
                    className={`text-xs font-medium transition-colors ${
                      resumeFilter === "recent"
                        ? "text-foreground"
                        : "text-default-500 hover:text-foreground"
                    }`}
                  >
                    {t("home.library.recent")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setResumeFilter("favorites")}
                    className={`text-xs font-medium transition-colors ${
                      resumeFilter === "favorites"
                        ? "text-foreground"
                        : "text-default-500 hover:text-foreground"
                    }`}
                  >
                    {t("home.library.favorites")}
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => navigate("library")}
              className="group text-xs text-default-500 hover:text-foreground inline-flex items-center gap-1 transition-colors active:scale-95"
            >
              {t("home.library.viewAll")}
              <ArrowRight
                size="0.95em"
                className="transition-transform duration-150 group-hover:translate-x-0.5"
              />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {resumeGames.map((game) => {
              const running = isRunning && runningGameId === game.id;
              return (
                <motion.div
                  key={game.id}
                  whileHover={HOVER_CARD}
                  whileTap={TAP_CARD}
                  transition={SPRING_SNAPPY}
                  onClick={() => openGame(game.id)}
                  className="group relative aspect-[16/9] rounded-xl overflow-hidden bg-content2 cursor-pointer"
                >
                  <CinemaBackdropImage
                    game={game}
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />

                  {running && (
                    <span
                      title={t("card.running")}
                      className="absolute top-3 left-3 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-black/60"
                    />
                  )}

                  <div className="absolute inset-x-0 bottom-0 p-3.5 flex items-end justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">
                        {game.title}
                      </div>
                      <div className="text-[11px] text-white/65 tabular-nums truncate">
                        {running
                          ? t("card.running")
                          : game.playtimeMinutes > 0
                          ? formatPlaytime(game.playtimeMinutes, locale)
                          : game.diskSizeBytes
                          ? formatBytes(game.diskSizeBytes, locale)
                          : game.developer}
                      </div>
                    </div>

                    <button
                      type="button"
                      aria-label={
                        running
                          ? t("common.stop")
                          : game.installed
                          ? t("common.play")
                          : t("common.download")
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        if (running) stopGame();
                        else if (game.installed) launchGame(game.id);
                        else openReleasesModal(game.id);
                      }}
                      className="w-9 h-9 rounded-full bg-white text-black flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 hover:scale-105 active:scale-90 transition-all shrink-0 shadow-lg"
                    >
                      {running ? (
                        <Stop weight="fill" size="0.95em" />
                      ) : game.installed ? (
                        <Play weight="fill" size="0.95em" />
                      ) : (
                        <DownloadSimple weight="fill" size="0.95em" />
                      )}
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. Catalogue — Onglets soulignés + Posters 2:3 borderless */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-divider/40 pb-3">
          <div className="flex items-center gap-6">
            <h2 className="text-lg font-semibold tracking-tight text-foreground">
              {t("home.catalog.title")}
            </h2>
            <div className="flex items-center gap-4">
              {tabs.map((item) => {
                const active = catalogTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setCatalogTab(item.key)}
                    className={`relative pb-3 -mb-3 text-xs font-medium transition-colors ${
                      active
                        ? "text-foreground"
                        : "text-default-500 hover:text-foreground"
                    }`}
                  >
                    {item.label}
                    {active && (
                      <motion.span
                        layoutId="home-catalog-tab"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-x-0 bottom-0 h-0.5 bg-primary rounded-full"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate("catalog")}
            className="group text-xs text-default-500 hover:text-foreground inline-flex items-center gap-1 transition-colors active:scale-95"
          >
            {t("home.catalog.explore")}
            <ArrowRight
              size="0.95em"
              className="transition-transform duration-150 group-hover:translate-x-0.5"
            />
          </button>
        </div>

        {catalogLoading && catalogGames.length === 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className={`space-y-2 ${i >= 4 ? "hidden xl:block" : ""}`}
              >
                <Skeleton className="w-full aspect-[2/3] rounded-xl" />
                <Skeleton className="h-3.5 w-3/4 rounded" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
            {catalogGames.slice(0, 6).map((game, idx) => {
              const srcs = availabilityMap[game.id];
              const checked =
                hasSyncedSources &&
                Object.prototype.hasOwnProperty.call(availabilityMap, game.id);
              const isFree = isGameFreeToPlay(game);
              const f2pUrl = getFreeToPlayDownloadUrl(game);
              const storeLabel = getFreeToPlayStoreLabel(game);
              const hasSources = Boolean(srcs && srcs.length > 0);
              const isDimmed =
                (isFree && dimFreeToPlay && !hasSources) ||
                (!isFree && checked && !hasSources && dimUnavailable);

              return (
                <motion.div
                  key={game.id}
                  whileHover={HOVER_CARD}
                  whileTap={TAP_CARD}
                  transition={SPRING_SNAPPY}
                  onClick={() => openGame(game.id)}
                  className={`group cursor-pointer space-y-2 transition-opacity ${
                    idx >= 4 ? "hidden xl:block" : ""
                  } ${isDimmed ? "opacity-55 hover:opacity-100" : ""}`}
                >
                  <div className="relative aspect-[2/3] rounded-xl overflow-hidden bg-content2">
                    <CinemaPosterImage
                      game={game}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                    <div className="absolute inset-x-0 bottom-0 p-2.5 pt-8 bg-gradient-to-t from-black/85 via-black/35 to-transparent opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (f2pUrl && !hasSources) {
                            openExternalUrl(f2pUrl);
                          } else {
                            openReleasesModal(game.id);
                          }
                        }}
                        className="w-full py-1.5 rounded-lg bg-white/95 text-black text-xs font-semibold hover:bg-white active:scale-[0.97] transition-all inline-flex items-center justify-center gap-1.5"
                      >
                        {f2pUrl && !hasSources ? (
                          <>
                            <ArrowSquareOut weight="bold" size="1em" />
                            {storeLabel ?? t("common.free")}
                          </>
                        ) : (
                          t("common.download")
                        )}
                      </button>
                    </div>
                  </div>
                  <div className="space-y-0.5 px-0.5">
                    <div className="text-xs font-medium text-foreground truncate group-hover:text-primary transition-colors">
                      {game.title}
                    </div>
                    <div className="text-[11px] text-default-500 truncate">
                      {hasSources && srcs
                        ? `${srcs.length} ${
                            srcs.length > 1 ? t("common.sources") : t("common.source")
                          }`
                        : isFree
                        ? t("common.free")
                        : game.developer}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
