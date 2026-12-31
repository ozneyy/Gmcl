import { useMemo, useState } from "react";
import { Button, Input, Tab, Tabs } from "@heroui/react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SourceBadge } from "@/components/ui/SourceBadge";
import {
  CheckCircle,
  CloudArrowDown,
  FolderSimplePlus,
  ListBullets,
  MagnifyingGlass,
  Play,
  Plus,
  SquaresFour,
  Star,
} from "@phosphor-icons/react";
import { GameCard } from "@/components/cards/GameCard";
import { useAppStore } from "@/stores/useAppStore";
import { useUiStore } from "@/stores/useUiStore";
import { formatBytes, formatPlaytime, formatRelativeDate } from "@/lib/format";
import { useTranslation } from "@/lib/i18n";

export function LibraryPage() {
  const { t, locale } = useTranslation();
  const { games, launchGame, toggleFavorite } = useAppStore();
  const {
    libraryViewMode,
    setLibraryViewMode,
    openGame,
    setAddGameModalOpen,
  } = useUiStore();

  const [tab, setTab] = useState<"installed" | "favorites" | "all">("installed");
  const [query, setQuery] = useState("");

  const accentIconClass = "accent-icon";

  const filtered = useMemo(() => {
    return games.filter((g) => {
      if (tab === "installed" && !g.installed) return false;
      if (tab === "favorites" && !g.favorite) return false;
      if (
        query.trim() &&
        !`${g.title} ${g.developer} ${g.genres.join(" ")}`
          .toLowerCase()
          .includes(query.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [games, tab, query]);

  return (
    <div className="space-y-5 pb-8">
      {/* En-tête */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t("library.title")}</h1>
          <p className="text-xs text-default-500">
            {t("library.subtitle", { count: games.filter((g) => g.installed).length })}{" "}
            <span className="font-mono tabular-nums">
              {formatBytes(
                games.reduce((acc, g) => acc + (g.diskSizeBytes ?? 0), 0),
                locale
              )}
            </span>{" "}
            {t("library.used")}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="flat"
            className="bg-content1 hover:bg-content2 font-medium"
            startContent={
              <FolderSimplePlus weight="fill" size="1.15em" className={accentIconClass} />
            }
            onPress={() => setAddGameModalOpen(true, "folder")}
          >
            {t("library.scanFolder")}
          </Button>
          <Button
            size="sm"
            color="primary"
            className="font-medium"
            startContent={
              <Plus weight="fill" size="1.1em" className="text-primary-foreground" />
            }
            onPress={() => setAddGameModalOpen(true, "manual")}
          >
            {t("library.addExe")}
          </Button>
        </div>
      </div>

      {/* Barre de filtres + Switch Grille / Liste */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <Tabs
          size="sm"
          selectedKey={tab}
          onSelectionChange={(k) => setTab(k as "installed" | "favorites" | "all")}
          classNames={{
            tabList: "bg-content2/90 p-1 rounded-xl",
            cursor: "!bg-primary shadow-none",
            tabContent: "group-data-[selected=true]:!text-primary-foreground font-medium",
          }}
        >
          <Tab key="installed" title={t("library.tab.installed")} />
          <Tab key="favorites" title={t("library.tab.favorites")} />
          <Tab key="all" title={t("library.tab.all")} />
        </Tabs>

        <div className="flex items-center gap-2">
          <Input
            size="sm"
            variant="flat"
            value={query}
            onValueChange={setQuery}
            placeholder={t("library.filterPlaceholder")}
            className="w-full md:w-64"
            startContent={
              <MagnifyingGlass weight="fill" size="1.1em" className={accentIconClass} />
            }
          />

          <div className="flex items-center p-0.5 rounded-xl bg-content2/80 shrink-0">
            <button
              type="button"
              aria-label={t("library.gridView")}
              onClick={() => setLibraryViewMode("grid")}
              className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                libraryViewMode === "grid"
                  ? "bg-primary text-primary-foreground"
                  : "text-default-500 hover:text-foreground"
              }`}
            >
              <SquaresFour weight="fill" size="1.1em" />
            </button>
            <button
              type="button"
              aria-label={t("library.listView")}
              onClick={() => setLibraryViewMode("list")}
              className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                libraryViewMode === "list"
                  ? "bg-primary text-primary-foreground"
                  : "text-default-500 hover:text-foreground"
              }`}
            >
              <ListBullets weight="fill" size="1.1em" />
            </button>
          </div>
        </div>
      </div>

      {/* Contenu : Grille 2:3 ou Liste dense */}
      {filtered.length === 0 ? (
        <div className="surface-card p-10 text-center text-sm text-default-500">
          {t("library.empty")}
        </div>
      ) : libraryViewMode === "grid" ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
          {filtered.map((game) => (
            <GameCard key={game.id} game={game} />
          ))}
        </div>
      ) : (
        <div className="surface-card overflow-hidden">
          <div className="divide-y divide-divider/60">
            {filtered.map((game) => (
              <div
                key={game.id}
                onClick={() => openGame(game.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === "Enter" && openGame(game.id)}
                className="px-4 py-2.5 flex items-center justify-between gap-4 hover:bg-content2/50 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={game.coverUrl}
                    alt={game.title}
                    className="w-8 h-11 rounded-md object-cover bg-content2 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-semibold truncate">
                        {game.title}
                      </span>
                      <SourceBadge game={game} size="xs" />
                      <StatusBadge
                        styleOverride="icon"
                        tone={game.installed ? "success" : "default"}
                        icon={
                          game.installed ? (
                            <CheckCircle weight="fill" size="0.95em" />
                          ) : (
                            <CloudArrowDown weight="fill" size="0.95em" />
                          )
                        }
                        tooltip={
                          game.installed
                            ? t("common.installed")
                            : t("library.inLibraryNotInstalled")
                        }
                      >
                        {game.installed ? t("common.installed") : t("library.notInstalled")}
                      </StatusBadge>
                    </div>
                    <div className="text-xs text-default-500 truncate">
                      {game.developer} · {game.genres.slice(0, 2).join(", ")}
                    </div>
                  </div>
                </div>

                <div className="hidden md:flex items-center gap-6 text-xs font-mono tabular-nums text-default-500 shrink-0">
                  <span className="w-20 text-right">
                    {game.diskSizeBytes ? formatBytes(game.diskSizeBytes, locale) : "—"}
                  </span>
                  <span className="w-20 text-right">
                    {formatPlaytime(game.playtimeMinutes, locale)}
                  </span>
                  <span className="w-24 text-right">
                    {formatRelativeDate(game.lastPlayed, locale)}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    aria-label={t("card.favorite")}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFavorite(game.id);
                    }}
                    className={`w-7 h-7 rounded-lg flex items-center justify-center hover:bg-content2 ${
                      game.favorite ? "text-warning" : "text-default-400"
                    }`}
                  >
                    <Star weight="fill" size="1.05em" />
                  </button>
                  {game.installed && (
                    <Button
                      size="sm"
                      color="primary"
                      className="h-7 px-3 text-xs font-medium"
                      startContent={
                        <Play weight="fill" size="1em" className="text-primary-foreground" />
                      }
                      onPress={() => launchGame(game.id)}
                    >
                      {t("common.play")}
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
