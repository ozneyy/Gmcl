import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Skeleton } from "@heroui/react";
import {
  ArrowRight,
  Clock,
  Compass,
  Fire,
  TrendUp,
} from "@phosphor-icons/react";
import { GameCard } from "@/components/cards/GameCard";
import {
  queryCatalogGames,
  type CatalogSort,
} from "@/services/catalogApi";
import { batchQueryGameSources } from "@/services/sourcesService";
import { useAppStore } from "@/stores/useAppStore";
import { useUiStore } from "@/stores/useUiStore";
import { isGameFreeToPlay } from "@/lib/freeToPlay";
import { useTranslation } from "@/lib/i18n";
import type { Game } from "@/types/gmcl";

type HomeCatalogTab = Extract<CatalogSort, "trending" | "recent" | "popular">;

const MAX_CARDS = 8;

export function HomeCatalogSection() {
  const { t } = useTranslation();
  const { games: localGames, sources, sourcesVersion, upsertCatalogGames } =
    useAppStore();
  const { navigate, deprioritizeFreeToPlay, hideFreeToPlayInTrending } = useUiStore();

  const [tab, setTab] = useState<HomeCatalogTab>("trending");
  const [remoteGames, setRemoteGames] = useState<Game[]>([]);
  const [loading, setLoading] = useState(true);
  const [availabilityMap, setAvailabilityMap] = useState<
    Record<string, string[]>
  >({});

  const sourcesCacheRef = useRef<Map<string, string[]>>(new Map());
  const accentIconClass = "accent-icon";

  const installedIds = useMemo(
    () => new Set(localGames.filter((g) => g.installed).map((g) => g.id)),
    [localGames]
  );

  const installedSteamIds = useMemo(
    () =>
      new Set(
        localGames
          .filter((g) => g.installed && g.steamAppId > 0)
          .map((g) => g.steamAppId)
      ),
    [localGames]
  );

  const activeSources = useMemo(
    () => sources.filter((s) => s.enabled),
    [sources]
  );
  const enabledSourceIds = useMemo(
    () => activeSources.map((s) => s.id),
    [activeSources]
  );
  const enabledSourcesKey = useMemo(
    () => `${sourcesVersion}:${enabledSourceIds.join(",")}`,
    [sourcesVersion, enabledSourceIds]
  );
  const hasSyncedSources = useMemo(
    () => activeSources.some((s) => s.entriesCount > 0),
    [activeSources]
  );

  // Chargement live du catalogue (dédupliqué avec les jeux déjà installés)
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);

    void queryCatalogGames({
      sort: tab,
      limit: 24,
      offset: 0,
      hideFreeToPlay: hideFreeToPlayInTrending,
      deprioritizeFreeToPlay,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        const merged = upsertCatalogGames(res.games);
        setRemoteGames(merged);
      })
      .catch((err) => {
        if ((err as Error).name === "AbortError") return;
        setRemoteGames([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [tab, hideFreeToPlayInTrending, deprioritizeFreeToPlay, upsertCatalogGames]);

  // Fallback intelligent sur les jeux non installés du store si l'API est indisponible
  const displayedGames = useMemo(() => {
    const shouldHideF2P =
      hideFreeToPlayInTrending && (tab === "trending" || tab === "popular");

    const applyF2PRules = (list: Game[]): Game[] => {
      let next = shouldHideF2P ? list.filter((g) => !isGameFreeToPlay(g)) : list;
      if (deprioritizeFreeToPlay && !shouldHideF2P) {
        const nonFree: Game[] = [];
        const free: Game[] = [];
        for (const g of next) {
          if (isGameFreeToPlay(g)) free.push(g);
          else nonFree.push(g);
        }
        next = [...nonFree, ...free];
      }
      return next;
    };

    const notInstalledRemote = remoteGames.filter(
      (g) =>
        !installedIds.has(g.id) &&
        !(g.steamAppId > 0 && installedSteamIds.has(g.steamAppId))
    );
    if (notInstalledRemote.length > 0) {
      return applyF2PRules(notInstalledRemote).slice(0, MAX_CARDS);
    }
    if (remoteGames.length > 0) {
      return applyF2PRules(remoteGames).slice(0, MAX_CARDS);
    }
    return applyF2PRules(localGames.filter((g) => !g.installed)).slice(0, MAX_CARDS);
  }, [
    remoteGames,
    installedIds,
    installedSteamIds,
    localGames,
    tab,
    deprioritizeFreeToPlay,
    hideFreeToPlayInTrending,
  ]);

  // Réinitialise le cache d'availability quand les sources actives changent
  useEffect(() => {
    sourcesCacheRef.current.clear();
    setAvailabilityMap({});
  }, [enabledSourcesKey]);

  // Vérification batch des sources Hydra pour afficher le ticker dynamique
  useEffect(() => {
    if (!hasSyncedSources || displayedGames.length === 0) return;

    const missing: Array<{ id: string; title: string }> = [];
    const fromCache: Record<string, string[]> = {};

    for (const g of displayedGames) {
      const cached = sourcesCacheRef.current.get(g.id);
      if (cached !== undefined) {
        fromCache[g.id] = cached;
      } else {
        missing.push({ id: g.id, title: g.title });
      }
    }

    if (Object.keys(fromCache).length > 0) {
      setAvailabilityMap((prev) => ({ ...prev, ...fromCache }));
    }
    if (missing.length === 0) return;

    let cancelled = false;
    void batchQueryGameSources(missing, enabledSourceIds)
      .then((res) => {
        if (cancelled) return;
        for (const [id, list] of Object.entries(res)) {
          sourcesCacheRef.current.set(id, list);
        }
        setAvailabilityMap((prev) => ({ ...prev, ...res }));
      })
      .catch(() => {
        // ignore worker cancellation
      });

    return () => {
      cancelled = true;
    };
  }, [displayedGames, enabledSourceIds, hasSyncedSources, enabledSourcesKey]);

  const tabOptions: Array<{
    key: HomeCatalogTab;
    label: string;
    icon: JSX.Element;
  }> = [
    {
      key: "trending",
      label: t("home.catalog.trending"),
      icon: <TrendUp weight="fill" size="0.95em" />,
    },
    {
      key: "recent",
      label: t("home.catalog.recent"),
      icon: <Clock weight="fill" size="0.95em" />,
    },
    {
      key: "popular",
      label: t("home.catalog.popular"),
      icon: <Fire weight="fill" size="0.95em" />,
    },
  ];

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Compass weight="fill" size="1.15em" className={accentIconClass} />
            <h2 className="text-base font-semibold text-foreground">
              {t("home.catalog.title")}
            </h2>
          </div>

          <div className="inline-flex items-center gap-1 p-0.5 rounded-xl bg-content2/70">
            {tabOptions.map((opt) => {
              const active = tab === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setTab(opt.key)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors inline-flex items-center gap-1.5 ${
                    active
                      ? "bg-content1 text-foreground shadow-sm"
                      : "text-default-500 hover:text-foreground"
                  }`}
                >
                  <span className={active ? accentIconClass : "opacity-75"}>
                    {opt.icon}
                  </span>
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <Button
          size="sm"
          variant="light"
          className="text-xs text-default-500 hover:text-foreground"
          endContent={
            <ArrowRight weight="fill" size="1em" className={accentIconClass} />
          }
          onPress={() => navigate("catalog")}
        >
          {t("home.catalog.explore")}
        </Button>
      </div>

      {loading && displayedGames.length === 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
          {Array.from({ length: MAX_CARDS }).map((_, idx) => (
            <div
              key={idx}
              className={`surface-card overflow-hidden p-2 space-y-2.5 ${
                idx >= 6 ? "hidden lg:block xl:hidden" : ""
              }`}
            >
              <Skeleton className="w-full aspect-[2/3] rounded-xl" />
              <div className="space-y-1.5 px-1 pb-1">
                <Skeleton className="h-3.5 w-4/5 rounded-md" />
                <Skeleton className="h-2.5 w-1/2 rounded-md" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
          {displayedGames.map((game, idx) => (
            <GameCard
              key={game.id}
              game={game}
              className={idx >= 6 ? "hidden lg:flex xl:hidden" : undefined}
              showDynamicSources={hasSyncedSources}
              availableSources={availabilityMap[game.id]}
              sourcesChecked={
                hasSyncedSources &&
                Object.prototype.hasOwnProperty.call(availabilityMap, game.id)
              }
            />
          ))}
        </div>
      )}
    </section>
  );
}
