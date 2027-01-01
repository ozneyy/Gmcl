import { useEffect, useMemo, useState } from "react";
import { Tooltip } from "@heroui/react";
import {
  ArrowSquareOut,
  CheckCircle,
  CloudArrowDown,
  DownloadSimple,
  GameController,
  LinkSimple,
  Play,
  Star,
} from "@phosphor-icons/react";
import { PulsingPlayIcon, StatusBadge } from "@/components/ui/StatusBadge";
import { SourceBadge, resolveGameSource } from "@/components/ui/SourceBadge";
import {
  getFreeToPlayDownloadUrl,
  isGameFreeToPlay,
  openExternalUrl,
} from "@/lib/freeToPlay";
import { getSourceColor } from "@/lib/sourceColor";
import type { Game } from "@/types/gmcl";
import { formatPlaytime } from "@/lib/format";
import { getSteamCoverFallbacks, resolveHashedSteamCover } from "@/services/catalogApi";
import { useUiStore } from "@/stores/useUiStore";
import { useAppStore } from "@/stores/useAppStore";
import { useTranslation } from "@/lib/i18n";

// Un seul timer partagé pour toutes les cartes du catalogue (zéro surcharge CPU)
let sharedTickCount = 0;
const tickListeners = new Set<() => void>();
let sharedTickTimer: ReturnType<typeof setInterval> | null = null;

function useSharedSourceTick(active: boolean): number {
  const [tick, setTick] = useState(sharedTickCount);

  useEffect(() => {
    if (!active) return;
    const listener = () => setTick(sharedTickCount);
    tickListeners.add(listener);
    if (!sharedTickTimer) {
      sharedTickTimer = setInterval(() => {
        sharedTickCount += 1;
        tickListeners.forEach((fn) => fn());
      }, 2200);
    }
    return () => {
      tickListeners.delete(listener);
      if (tickListeners.size === 0 && sharedTickTimer) {
        clearInterval(sharedTickTimer);
        sharedTickTimer = null;
      }
    };
  }, [active]);

  return tick;
}

function DynamicSourceTicker({
  sources,
}: {
  sources: string[];
}) {
  const { t } = useTranslation();
  const multi = sources.length > 1;
  const tick = useSharedSourceTick(multi);
  const activeIdx = multi ? tick % sources.length : 0;

  if (sources.length === 0) return null;

  if (!multi) {
    const name = sources[0];
    const color = getSourceColor(name);
    return (
      <Tooltip content={t("card.sourceAvailable", { name })} size="sm" delay={250} closeDelay={0}>
        <span
          className={`inline-flex items-center gap-1 text-[10px] font-semibold shrink-0 max-w-[46%] leading-none ${color.text}`}
        >
          <LinkSimple weight="fill" size="1.15em" className="shrink-0" />
          <span className="truncate">{name}</span>
        </span>
      </Tooltip>
    );
  }

  return (
    <Tooltip
      content={t("card.sourcesAvailable", { count: sources.length, list: sources.join(" · ") })}
      size="sm"
      delay={250}
      closeDelay={0}
    >
      <div className="h-[16px] overflow-hidden shrink-0 max-w-[48%] select-none">
        <div
          className="flex flex-col transition-transform duration-300 ease-out will-change-transform"
          style={{ transform: `translateY(-${activeIdx * 16}px)` }}
        >
          {sources.map((name) => {
            const color = getSourceColor(name);
            return (
              <span
                key={name}
                className={`h-[16px] inline-flex items-center justify-end gap-1 text-[10px] font-semibold leading-none ${color.text}`}
              >
                <LinkSimple weight="fill" size="1.15em" className="shrink-0" />
                <span className="truncate">{name}</span>
              </span>
            );
          })}
        </div>
      </div>
    </Tooltip>
  );
}

interface GameCardProps {
  game: Game;
  compact?: boolean;
  availableSources?: string[];
  sourcesChecked?: boolean;
  showDynamicSources?: boolean;
  className?: string;
}

export function GameCard({
  game,
  compact = false,
  availableSources,
  sourcesChecked = false,
  showDynamicSources = false,
  className = "",
}: GameCardProps) {
  const fallbacks = useMemo(
    () => getSteamCoverFallbacks(game.steamAppId, game.coverUrl),
    [game.steamAppId, game.coverUrl]
  );
  const [fallbackIdx, setFallbackIdx] = useState(0);
  const [hashedCover, setHashedCover] = useState<string | null>(null);
  const [resolvedTried, setResolvedTried] = useState(false);
  const [imgError, setImgError] = useState(false);

  const { openGame, openReleasesModal, dimFreeToPlay, dimUnavailable } = useUiStore();
  const { launchGame, toggleFavorite, patchCatalogGame, runningGameId } = useAppStore();
  const { t, locale } = useTranslation();

  useEffect(() => {
    setFallbackIdx(0);
    setHashedCover(null);
    setResolvedTried(false);
    setImgError(false);
  }, [game.id, game.coverUrl]);

  const currentSrc = hashedCover ?? fallbacks[fallbackIdx] ?? "";

  const handleImgError = () => {
    if (!hashedCover && fallbackIdx + 1 < fallbacks.length) {
      setFallbackIdx((i) => i + 1);
      return;
    }
    if (!resolvedTried && game.steamAppId > 0) {
      setResolvedTried(true);
      void resolveHashedSteamCover(game.steamAppId).then((url) => {
        if (url && url !== currentSrc) {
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

  const accentIconClass = "accent-icon";
  const isRunning = runningGameId === game.id;
  const resolvedSources = useMemo(() => {
    if (availableSources) return availableSources;
    if (game.releases.length > 0) {
      return Array.from(new Set(game.releases.map((r) => r.sourceName).filter(Boolean)));
    }
    return [];
  }, [availableSources, game.releases]);
  const isUnavailable = Boolean(
    sourcesChecked && !game.installed && resolvedSources.length === 0
  );
  const isFreeToPlay = isGameFreeToPlay(game);
  const storeSource = resolveGameSource(game);
  const isFreeWithoutHydra = Boolean(
    !game.installed && resolvedSources.length === 0 && isFreeToPlay
  );
  const isFreeOnSteam = isFreeWithoutHydra && storeSource === "steam";
  const isFreeOnEpic = isFreeWithoutHydra && storeSource === "epic";
  const isFreeOnRiot = isFreeWithoutHydra && storeSource === "riot";
  const isFreeUnavailable = isFreeOnSteam || isFreeOnEpic || isFreeOnRiot;
  const freeDownloadUrl = isFreeUnavailable ? getFreeToPlayDownloadUrl(game) : null;
  const visualFreeSteam = dimFreeToPlay && isFreeOnSteam;
  const visualFreeEpic = dimFreeToPlay && isFreeOnEpic;
  const visualFreeRiot = dimFreeToPlay && isFreeOnRiot;
  const visualUnavailable = dimUnavailable && isUnavailable && !isFreeUnavailable;
  const coverFilterClass = visualFreeSteam
    ? "saturate-[0.35] brightness-[0.82] opacity-70 group-hover:saturate-[0.65] group-hover:opacity-90"
    : visualFreeEpic
    ? "saturate-[0.2] brightness-[0.9] opacity-70 group-hover:saturate-[0.5] group-hover:opacity-90"
    : visualFreeRiot
    ? "saturate-[0.35] brightness-[0.82] opacity-70 group-hover:saturate-[0.65] group-hover:opacity-90"
    : visualUnavailable
    ? "grayscale opacity-45 group-hover:opacity-70"
    : "";
  const titleColorClass = visualFreeSteam
    ? "text-[#3b9ad9] dark:text-[#66c0f4]/85"
    : visualFreeEpic
    ? "text-foreground/75 dark:text-white/80"
    : visualFreeRiot
    ? "text-[#d90429] dark:text-[#ff4655]/90"
    : visualUnavailable
    ? "text-default-500"
    : "text-foreground";
  const cardBorderClass = visualFreeSteam
    ? "border-[#66c0f4]/30 hover:border-[#66c0f4]/55"
    : visualFreeEpic
    ? "border-white/25 hover:border-white/45"
    : visualFreeRiot
    ? "border-[#ff4655]/35 hover:border-[#ff4655]/60"
    : "";
  const badgeSourceCount = sourcesChecked
    ? resolvedSources.length
    : game.releases.length;

  return (
    <div
      onClick={() => openGame(game.id)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === "Enter" && openGame(game.id)}
      className={`surface-card group overflow-hidden cursor-pointer transition-all duration-200 hover:-translate-y-1 active:scale-[0.985] flex-col ${cardBorderClass} ${className || "flex"}`}
    >
      {/* Jaquette verticale 2:3 */}
      <div className="relative aspect-[2/3] w-full overflow-hidden bg-content2">
        {currentSrc && !imgError ? (
          <img
            src={currentSrc}
            alt={game.title}
            loading="lazy"
            decoding="async"
            onError={handleImgError}
            className={`w-full h-full object-cover transition-all duration-300 group-hover:scale-[1.03] ${coverFilterClass}`}
          />
        ) : (
          <div
            className={`w-full h-full flex flex-col items-center justify-center p-4 text-center bg-gradient-to-b from-content2 to-content1 transition-all duration-300 ${coverFilterClass}`}
          >
            <GameController
              weight="fill"
              size="2.2em"
              className={`${accentIconClass} mb-2 opacity-80`}
            />
            <span className="text-xs font-semibold text-foreground line-clamp-2">
              {game.title}
            </span>
          </div>
        )}

        {/* Teinte grisée colorée pour les Free-to-Play (Steam = bleu, Epic = blanc, Riot = rouge) */}
        {visualFreeSteam && (
          <>
            <div className="pointer-events-none absolute inset-0 bg-[#1b6ca8]/35 mix-blend-color transition-opacity duration-300 group-hover:opacity-60" />
            <div className="pointer-events-none absolute inset-0 bg-[#0d1f30]/25 transition-opacity duration-300 group-hover:opacity-40" />
          </>
        )}
        {visualFreeEpic && (
          <>
            <div className="pointer-events-none absolute inset-0 bg-white/25 mix-blend-soft-light transition-opacity duration-300 group-hover:opacity-50" />
            <div className="pointer-events-none absolute inset-0 bg-white/10 transition-opacity duration-300 group-hover:opacity-30" />
          </>
        )}
        {visualFreeRiot && (
          <>
            <div className="pointer-events-none absolute inset-0 bg-[#eb0029]/35 mix-blend-color transition-opacity duration-300 group-hover:opacity-60" />
            <div className="pointer-events-none absolute inset-0 bg-[#2b0910]/25 transition-opacity duration-300 group-hover:opacity-40" />
          </>
        )}

        {/* Badges haut */}
        <div className="absolute top-2 left-2 right-2 flex items-center justify-between">
          {game.installed ? (
            <StatusBadge
              surface="cover"
              styleOverride="icon"
              tone={isRunning ? "primary" : "success"}
              pulse={isRunning}
              icon={
                isRunning ? (
                  <PulsingPlayIcon size="1em" />
                ) : (
                  <CheckCircle weight="fill" size="0.95em" />
                )
              }
            >
              {isRunning ? t("card.running") : t("common.installed")}
            </StatusBadge>
          ) : isFreeUnavailable ? (
            <StatusBadge
              surface="cover"
              styleOverride="icon"
              tone="default"
              mono
              icon={<GameController weight="fill" size="0.95em" />}
              tooltip={t("card.freeOnStore", {
                store: isFreeOnSteam
                  ? "Steam"
                  : isFreeOnRiot
                  ? "Riot Games"
                  : "Epic Games",
              })}
            >
              {t("common.free")}
            </StatusBadge>
          ) : (
            <StatusBadge
              surface="cover"
              styleOverride="icon"
              tone="default"
              mono
              icon={<CloudArrowDown weight="fill" size="0.95em" />}
              tooltip={
                badgeSourceCount > 0
                  ? t("card.notInstalledSources", {
                      count: badgeSourceCount,
                      unit: badgeSourceCount > 1 ? t("common.sources") : t("common.source"),
                    })
                  : t("card.noSources")
              }
            >
              {badgeSourceCount} {badgeSourceCount > 1 ? t("common.sources") : t("common.source")}
            </StatusBadge>
          )}

          <button
            type="button"
            aria-label={t("card.favorite")}
            onClick={(e) => {
              e.stopPropagation();
              toggleFavorite(game.id);
            }}
            className={`inline-flex items-center justify-center text-[25px] drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)] transition-all duration-150 hover:scale-110 active:scale-90 ${
              game.favorite
                ? "text-warning opacity-100"
                : "text-white/80 hover:text-white opacity-0 group-hover:opacity-100"
            }`}
          >
            <Star weight="fill" size="1em" />
          </button>
        </div>

        {/* Overlay d'action rapide au survol */}
        <div className="absolute inset-x-0 bottom-0 p-2.5 pt-10 bg-gradient-to-t from-black/85 via-black/45 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (game.installed) {
                launchGame(game.id);
              } else if (freeDownloadUrl) {
                openExternalUrl(freeDownloadUrl);
              } else {
                openReleasesModal(game.id);
              }
            }}
            className="w-full h-8 rounded-lg bg-primary hover:bg-primary-600 text-primary-foreground text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.97] transition-all"
          >
            {game.installed ? (
              <>
                <Play weight="fill" size="1.05em" />
                {t("common.play")}
              </>
            ) : freeDownloadUrl ? (
              <>
                <ArrowSquareOut weight="bold" size="1.05em" />
                {t("card.downloadOnStore", {
                  store: isFreeOnSteam ? "Steam" : isFreeOnRiot ? "Riot" : "Epic",
                })}
              </>
            ) : (
              <>
                <DownloadSimple weight="fill" size="1.05em" />
                {t("common.download")}
              </>
            )}
          </button>
        </div>
      </div>

      {/* Pied de carte sobre */}
      {!compact && (
        <div className="p-2.5 flex flex-col gap-0.5">
          <div className="flex items-center justify-between gap-1.5 min-w-0">
            <span className={`text-xs font-semibold truncate ${titleColorClass}`}>
              {game.title}
            </span>
            {showDynamicSources ? (
              resolvedSources.length > 0 ? (
                <DynamicSourceTicker sources={resolvedSources} />
              ) : isFreeUnavailable ? (
                <SourceBadge
                  source={storeSource}
                  size="xs"
                  className="!w-4 !h-4 [&>img]:!w-4 [&>img]:!h-4 [&>svg]:!w-4 [&>svg]:!h-4"
                />
              ) : null
            ) : (
              <SourceBadge game={game} size="xs" />
            )}
          </div>
          <div className="flex items-center justify-between text-[11px] text-default-500">
            <span className="truncate">{game.developer}</span>
            <span className="font-mono tabular-nums shrink-0 ml-2">
              {game.playtimeMinutes > 0
                ? formatPlaytime(game.playtimeMinutes, locale)
                : game.releaseYear}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
