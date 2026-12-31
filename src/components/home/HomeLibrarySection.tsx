import { useMemo, useState } from "react";
import { Button } from "@heroui/react";
import {
  ArrowRight,
  Books,
  Clock,
  FolderSimplePlus,
  HardDrive,
  Star,
} from "@phosphor-icons/react";
import { GameCard } from "@/components/cards/GameCard";
import { useAppStore } from "@/stores/useAppStore";
import { useUiStore } from "@/stores/useUiStore";
import { useTranslation } from "@/lib/i18n";

type LibraryFilter = "recent" | "favorites" | "installed";

export function HomeLibrarySection() {
  const { games } = useAppStore();
  const { navigate, setAddGameModalOpen } = useUiStore();
  const { t } = useTranslation();

  const [filter, setFilter] = useState<LibraryFilter>("recent");
  const accentIconClass = "accent-icon";

  const { installedGames, favoriteGames, displayedGames } = useMemo(() => {
    const installed = games.filter((g) => g.installed);
    const favorites = games.filter((g) => g.favorite);

    let list = installed;
    if (filter === "recent") {
      list = [...installed].sort((a, b) =>
        (b.lastPlayed ?? "").localeCompare(a.lastPlayed ?? "")
      );
    } else if (filter === "favorites") {
      list = [...favorites].sort((a, b) => b.playtimeMinutes - a.playtimeMinutes);
    } else {
      list = [...installed].sort((a, b) => b.playtimeMinutes - a.playtimeMinutes);
    }

    return {
      installedGames: installed,
      favoriteGames: favorites,
      displayedGames: list.slice(0, 8),
    };
  }, [games, filter]);

  const filterOptions: Array<{
    key: LibraryFilter;
    label: string;
    count: number;
    icon: JSX.Element;
  }> = [
    {
      key: "recent",
      label: t("home.library.recent"),
      count: installedGames.length,
      icon: <Clock weight="fill" size="0.95em" />,
    },
    {
      key: "favorites",
      label: t("home.library.favorites"),
      count: favoriteGames.length,
      icon: <Star weight="fill" size="0.95em" />,
    },
    {
      key: "installed",
      label: t("home.library.installed"),
      count: installedGames.length,
      icon: <HardDrive weight="fill" size="0.95em" />,
    },
  ];

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Books weight="fill" size="1.15em" className={accentIconClass} />
            <h2 className="text-base font-semibold text-foreground">
              {t("home.library.title")}
            </h2>
          </div>

          <div className="inline-flex items-center gap-1 p-0.5 rounded-xl bg-content2/70">
            {filterOptions.map((opt) => {
              const active = filter === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setFilter(opt.key)}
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
                  <span className="text-[10px] font-mono tabular-nums opacity-65">
                    {opt.count}
                  </span>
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
          onPress={() => navigate("library")}
        >
          {t("home.library.viewAll")}
        </Button>
      </div>

      {displayedGames.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
          {displayedGames.map((game, idx) => (
            <GameCard
              key={game.id}
              game={game}
              className={idx >= 6 ? "hidden lg:flex xl:hidden" : undefined}
            />
          ))}
        </div>
      ) : (
        <div className="surface-card p-6 text-center space-y-2">
          <p className="text-xs text-default-500">
            {filter === "favorites"
              ? t("home.library.emptyFavorites")
              : t("home.library.emptyInstalled")}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              size="sm"
              variant="flat"
              className="text-xs font-medium"
              onPress={() =>
                navigate(filter === "favorites" ? "library" : "catalog")
              }
            >
              {filter === "favorites"
                ? t("home.library.openLibrary")
                : t("home.library.browseCatalog")}
            </Button>
            {filter !== "favorites" && (
              <Button
                size="sm"
                variant="flat"
                color="primary"
                className="text-xs font-medium"
                startContent={<FolderSimplePlus weight="fill" size="1.1em" />}
                onPress={() => setAddGameModalOpen(true, "launchers")}
              >
                {t("home.library.importGames")}
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
