import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Button,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Spinner,
  Tab,
  Tabs,
} from "@heroui/react";
import {
  ArrowClockwise,
  CaretDown,
  Check,
  Clock,
  Compass,
  Fire,
  LinkSimple,
  MagnifyingGlass,
  Star,
  Tag,
  TrendUp,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { GameCard } from "@/components/cards/GameCard";
import { getSourceColor } from "@/lib/sourceColor";
import { useAppStore } from "@/stores/useAppStore";
import { useUiStore } from "@/stores/useUiStore";
import { isGameFreeToPlay } from "@/lib/freeToPlay";
import { useTranslation } from "@/lib/i18n";
import {
  CATALOG_CATEGORIES,
  queryCatalogGames,
  type CatalogSort,
} from "@/services/catalogApi";
import {
  batchQueryGameSources,
  searchSourceEntries,
} from "@/services/sourcesService";
import type { Game } from "@/types/gmcl";

const PAGE_SIZE = 24;

interface FilterDropdownOption {
  key: string;
  label: string;
  icon?: ReactNode;
}

function FilterDropdown({
  ariaLabel,
  placeholder,
  selectedKey,
  options,
  triggerIcon,
  onSelect,
  widthClass = "w-[180px]",
}: {
  ariaLabel: string;
  placeholder: string;
  selectedKey: string;
  options: FilterDropdownOption[];
  triggerIcon: ReactNode;
  onSelect: (key: string) => void;
  widthClass?: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const selected = options.find((o) => o.key === selectedKey) ?? options[0];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, search]);

  return (
    <Popover
      isOpen={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch("");
      }}
      placement="bottom-end"
      offset={6}
      classNames={{
        content:
          "p-0 w-[236px] surface-card overflow-hidden",
      }}
    >
      <PopoverTrigger>
        <button
          type="button"
          aria-label={ariaLabel}
          className={`${widthClass} h-9 px-3 rounded-xl bg-content2/90 hover:bg-content3/80 transition-colors flex items-center justify-between gap-2 text-xs font-medium text-foreground`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <span className="shrink-0 inline-flex items-center">{triggerIcon}</span>
            <span className="truncate">{selected?.label ?? ""}</span>
          </span>
          <CaretDown
            weight="bold"
            size="0.9em"
            className={`shrink-0 text-default-400 transition-transform ${
              open ? "rotate-180" : ""
            }`}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent>
        <div className="w-full">
          <div className="flex items-center gap-2 px-3 py-2 border-b border-divider">
            <MagnifyingGlass
              weight="bold"
              size="0.9em"
              className="text-default-400 shrink-0"
            />
            <input
              type="text"
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={placeholder}
              className="w-full bg-transparent text-xs text-foreground placeholder:text-default-400 border-0 outline-none focus:outline-none focus-visible:outline-none ring-0 focus:ring-0"
            />
            {search && (
              <button
                type="button"
                aria-label={t("search.clear")}
                onClick={() => setSearch("")}
                className="text-default-400 hover:text-foreground transition-colors shrink-0"
              >
                <X weight="bold" size="0.85em" />
              </button>
            )}
          </div>
          <div className="max-h-60 overflow-y-auto p-1.5 space-y-0.5">
            {filtered.length === 0 ? (
              <div className="py-4 text-center text-[11px] text-default-400">
                {t("catalog.noResult")}
              </div>
            ) : (
              filtered.map((opt) => {
                const isSelected = opt.key === selectedKey;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      onSelect(opt.key);
                      setOpen(false);
                      setSearch("");
                    }}
                    className={`w-full px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors text-left ${
                      isSelected
                        ? "bg-primary/15 text-primary font-semibold"
                        : "text-foreground hover:bg-content2/90"
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {opt.icon && (
                        <span className="shrink-0 inline-flex items-center">
                          {opt.icon}
                        </span>
                      )}
                      <span className="truncate">{opt.label}</span>
                    </span>
                    {isSelected && (
                      <Check weight="bold" size="0.95em" className="shrink-0" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function CatalogPage() {
  const { games: localGames, sources, sourcesVersion, upsertCatalogGames } = useAppStore();
  const { deprioritizeFreeToPlay, hideFreeToPlayInTrending } = useUiStore();
  const { t, locale } = useTranslation();

  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [sort, setSort] = useState<CatalogSort>("popular");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [selectedSourceId, setSelectedSourceId] = useState<string>("all");

  const [remoteGames, setRemoteGames] = useState<Game[]>([]);
  const [sourceGames, setSourceGames] = useState<Game[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const sourcesCacheRef = useRef<Map<string, string[]>>(new Map());
  const [availabilityMap, setAvailabilityMap] = useState<Record<string, string[]>>({});
  const accentIconClass = "accent-icon";
  const activeSources = useMemo(() => sources.filter((s) => s.enabled), [sources]);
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

  // Debounce 300ms sur la saisie
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const loadPage = useCallback(
    async (nextOffset: number, append: boolean) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (append) {
        setLoadingMore(true);
        setError(null);
      } else {
        setLoading(true);
        setError(null);
      }

      try {
        const result = await queryCatalogGames({
          query: debouncedQuery,
          sort,
          categoryId: selectedCategoryId,
          limit: PAGE_SIZE,
          offset: nextOffset,
          hideFreeToPlay: hideFreeToPlayInTrending,
          deprioritizeFreeToPlay,
          signal: controller.signal,
        });

        if (controller.signal.aborted || abortRef.current !== controller) return;

        const merged = upsertCatalogGames(result.games);
        setHasMore(append && result.games.length === 0 ? false : result.hasMore);
        setTotalCount(result.total);
        setOffset(nextOffset + result.games.length);
        setRemoteGames((prev) => {
          if (!append) return merged;
          const seen = new Set(prev.map((g) => g.id));
          return [...prev, ...merged.filter((g) => !seen.has(g.id))];
        });
      } catch (err) {
        if (
          (err as Error).name === "AbortError" ||
          controller.signal.aborted ||
          abortRef.current !== controller
        ) {
          return;
        }
        setError((err as Error).message || t("catalog.loadError"));
      } finally {
        if (abortRef.current === controller) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [
      debouncedQuery,
      sort,
      selectedCategoryId,
      hideFreeToPlayInTrending,
      deprioritizeFreeToPlay,
      upsertCatalogGames,
    ]
  );

  useEffect(() => {
    if (selectedSourceId !== "all") return;
    setOffset(0);
    void loadPage(0, false);
    return () => abortRef.current?.abort();
  }, [loadPage, selectedSourceId]);

  useEffect(() => {
    if (selectedSourceId === "all") {
      setSourceGames([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void searchSourceEntries(debouncedQuery, {
      sourceId: selectedSourceId,
      limit: 36,
    })
      .then((records) => {
        if (cancelled) return;
        const grouped = new Map<string, Game>();
        for (const rec of records) {
          const existingLocal = localGames.find(
            (g) => g.title.toLowerCase() === rec.normalizedTitle
          );
          const gameId = existingLocal?.id ?? `hydra-${rec.sourceId}-${rec.normalizedTitle.replace(/\s+/g, "-")}`;
          if (!grouped.has(gameId)) {
            grouped.set(
              gameId,
              existingLocal ?? {
                id: gameId,
                steamAppId: 0,
                source: "source",
                sourceName: rec.sourceName,
                title: rec.title,
                developer: rec.repackGroup ?? rec.sourceName,
                releaseYear:
                  new Date(rec.uploadDate).getFullYear() > 1990
                    ? new Date(rec.uploadDate).getFullYear()
                    : new Date().getFullYear(),
                genres: [rec.sourceName, rec.protocol.toUpperCase()],
                description: t("catalog.indexedFrom", {
                  source: rec.sourceName,
                  size: rec.fileSizeLabel,
                }),
                coverUrl: "",
                heroUrl: "",
                installed: false,
                favorite: false,
                playtimeMinutes: 0,
                weeklyActivity: [],
                releases: [],
              }
            );
          }
          const g = grouped.get(gameId)!;
          g.releases = [
            ...g.releases,
            {
              id: rec.id,
              sourceId: rec.sourceId,
              sourceName: rec.sourceName,
              title: rec.title,
              fileSizeBytes: rec.fileSizeBytes,
              fileSizeLabel: rec.fileSizeLabel,
              uploadDate: rec.uploadDate,
              protocol: rec.protocol,
              uri: rec.uri,
              uris: rec.uris,
              hosters: rec.hosters,
              version: rec.version,
              repackGroup: rec.repackGroup,
              edition: rec.edition,
              languages: rec.languages,
              archiveType: rec.archiveType,
            },
          ];
        }
        const built = upsertCatalogGames(Array.from(grouped.values()));
        setSourceGames(built);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setSourceGames([]);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedSourceId, debouncedQuery, localGames, upsertCatalogGames, sourcesVersion]);

  const displayedGames = useMemo(() => {
    const base = selectedSourceId === "all" ? remoteGames : sourceGames;
    const shouldHideF2P =
      selectedSourceId === "all" &&
      hideFreeToPlayInTrending &&
      (sort === "trending" || sort === "popular");

    let next = shouldHideF2P ? base.filter((g) => !isGameFreeToPlay(g)) : base;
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
  }, [
    selectedSourceId,
    remoteGames,
    sourceGames,
    sort,
    deprioritizeFreeToPlay,
    hideFreeToPlayInTrending,
  ]);

  // Réinitialise le cache d'availability quand les sources actives changent
  useEffect(() => {
    sourcesCacheRef.current.clear();
    setAvailabilityMap({});
  }, [enabledSourcesKey]);

  // Vérification batch ultra-rapide dans le Web Worker pour les jeux affichés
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

  const selectedSourceObj = useMemo(
    () => activeSources.find((s) => s.id === selectedSourceId) ?? null,
    [activeSources, selectedSourceId]
  );
  const selectedSourceColor = selectedSourceObj
    ? getSourceColor(selectedSourceObj.name)
    : null;

  return (
    <div className="space-y-4 pb-8">
      {/* En-tête + Recherche globale */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <Compass weight="fill" size="1.15em" className={accentIconClass} />
            {t("catalog.title")}
          </h1>
          <p className="text-xs text-default-500 mt-0.5">
            {debouncedQuery
              ? t("catalog.resultsFor", { query: debouncedQuery })
              : selectedCategoryId
              ? t("catalog.categoryIndexed", {
                  category: (() => {
                    const cat = CATALOG_CATEGORIES.find((c) => c.id === selectedCategoryId);
                    return cat ? (locale === "fr" ? cat.label : cat.apiValue) : "";
                  })(),
                  count: totalCount.toLocaleString(locale === "fr" ? "fr-FR" : "en-US"),
                })
              : t("catalog.subtitle", { count: activeSources.length })}
          </p>
        </div>

        <Input
          size="sm"
          variant="flat"
          isClearable
          value={query}
          onValueChange={setQuery}
          onClear={() => setQuery("")}
          placeholder={t("catalog.searchPlaceholder")}
          className="sm:w-80"
          startContent={
            <MagnifyingGlass weight="fill" size="1.1em" className={accentIconClass} />
          }
        />
      </div>

      {/* Barre de tri + sources locales */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs
          size="sm"
          selectedKey={sort}
          onSelectionChange={(k) => {
            setSelectedSourceId("all");
            setSort(k as CatalogSort);
          }}
          isDisabled={Boolean(debouncedQuery)}
          classNames={{
            tabList: "bg-content2/90 p-1 rounded-xl",
            cursor: "!bg-primary shadow-none",
            tabContent: "group-data-[selected=true]:!text-primary-foreground font-medium",
          }}
        >
          <Tab
            key="popular"
            title={
              <span className="flex items-center gap-1.5">
                <Fire weight="fill" size="1em" />
                {t("catalog.sort.popular")}
              </span>
            }
          />
          <Tab
            key="trending"
            title={
              <span className="flex items-center gap-1.5">
                <TrendUp weight="fill" size="1em" />
                {t("catalog.sort.trending")}
              </span>
            }
          />
          <Tab
            key="top_rated"
            title={
              <span className="flex items-center gap-1.5">
                <Star weight="fill" size="1em" />
                {t("catalog.sort.topRated")}
              </span>
            }
          />
          <Tab
            key="recent"
            title={
              <span className="flex items-center gap-1.5">
                <Clock weight="fill" size="1em" />
                {t("catalog.sort.recent")}
              </span>
            }
          />
        </Tabs>

        <div className="flex flex-wrap items-center gap-2">
          <FilterDropdown
            ariaLabel={t("catalog.filterBySource")}
            placeholder={t("catalog.searchSource")}
            selectedKey={selectedSourceId}
            triggerIcon={
              <LinkSimple
                weight="fill"
                size="1.05em"
                className={
                  selectedSourceColor ? selectedSourceColor.text : accentIconClass
                }
              />
            }
            options={[
              { key: "all", label: t("catalog.allSources") },
              ...activeSources.map((src) => {
                const srcColor = getSourceColor(src.name);
                return {
                  key: src.id,
                  label: src.name,
                  icon: (
                    <LinkSimple
                      weight="fill"
                      size="1em"
                      className={srcColor.text}
                    />
                  ),
                };
              }),
            ]}
            onSelect={(key) => setSelectedSourceId(key)}
            widthClass="w-[180px]"
          />

          <FilterDropdown
            ariaLabel={t("catalog.filterByGenre")}
            placeholder={t("catalog.searchGenre")}
            selectedKey={selectedCategoryId ?? "all"}
            triggerIcon={
              <Tag weight="fill" size="1.05em" className={accentIconClass} />
            }
            options={[
              { key: "all", label: t("catalog.allGenres") },
              ...CATALOG_CATEGORIES.map((cat) => ({
                key: cat.id,
                label: locale === "fr" ? cat.label : cat.apiValue,
              })),
            ]}
            onSelect={(key) => {
              setSelectedSourceId("all");
              setSelectedCategoryId(key === "all" ? null : key);
            }}
            widthClass="w-[175px]"
          />
        </div>
      </div>

      {/* Erreur */}
      {error && selectedSourceId === "all" && (
        <div className="surface-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-danger/30">
          <div className="flex items-center gap-2.5 text-sm text-danger">
            <WarningCircle weight="fill" size="1.3em" className="shrink-0" />
            <span>{error}</span>
          </div>
          <Button
            size="sm"
            variant="flat"
            startContent={<ArrowClockwise weight="bold" size="1em" />}
            onPress={() => void loadPage(0, false)}
          >
            {t("common.retry")}
          </Button>
        </div>
      )}

      {/* Grille 2:3 */}
      {loading && selectedSourceId === "all" ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
          {Array.from({ length: 12 }).map((_, i) => (
            <div
              key={i}
              className="surface-card overflow-hidden animate-pulse flex flex-col"
            >
              <div className="aspect-[2/3] w-full bg-content2" />
              <div className="p-2.5 space-y-1.5">
                <div className="h-3 w-3/4 rounded bg-content2" />
                <div className="h-2.5 w-1/2 rounded bg-content2/70" />
              </div>
            </div>
          ))}
        </div>
      ) : displayedGames.length === 0 ? (
        <div className="surface-card py-14 text-center space-y-2">
          <p className="text-sm font-medium text-foreground">{t("catalog.emptyTitle")}</p>
          <p className="text-xs text-default-500">
            {t("catalog.emptyDesc")}
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
            {displayedGames.map((game) => {
              const checked = hasSyncedSources && game.id in availabilityMap;
              const matchedList = availabilityMap[game.id];
              const fallbackList =
                game.releases.length > 0
                  ? Array.from(new Set(game.releases.map((r) => r.sourceName).filter(Boolean)))
                  : [];
              const mergedSources =
                matchedList !== undefined
                  ? Array.from(new Set([...matchedList, ...fallbackList]))
                  : fallbackList;

              return (
                <GameCard
                  key={game.id}
                  game={game}
                  availableSources={mergedSources}
                  sourcesChecked={checked}
                  showDynamicSources
                />
              );
            })}
          </div>

          {selectedSourceId === "all" && hasMore && (
            <div className="flex justify-center pt-2">
              <Button
                size="sm"
                variant="flat"
                color="primary"
                isLoading={loadingMore}
                isDisabled={loadingMore}
                spinner={<Spinner size="sm" color="current" />}
                onPress={() => {
                  if (!loadingMore) void loadPage(offset, true);
                }}
                className="px-6 font-medium"
              >
                {t("catalog.loadMore")}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
