import { useEffect, useRef, useState } from "react";
import { Command } from "cmdk";
import { AnimatePresence, motion } from "framer-motion";
import { Spinner, Tooltip } from "@heroui/react";
import {
  Code,
  Compass,
  DownloadSimple,
  GameController,
  GearSix,
  Globe,
  House,
  LinkSimple,
  MagnifyingGlass,
  Moon,
  Play,
  Stack,
  Sun,
  Tag,
  X,
} from "@phosphor-icons/react";
import { useUiStore } from "@/stores/useUiStore";
import { useAppStore } from "@/stores/useAppStore";
import { searchAnyGames } from "@/services/catalogApi";
import { isTauri } from "@/services/tauriBridge";
import { useTranslation } from "@/lib/i18n";
import type { Game } from "@/types/gmcl";

export function TitlebarSearch() {
  const { t } = useTranslation();
  const {
    commandOpen,
    setCommandOpen,
    theme,
    toggleTheme,
    cycleCardStyle,
    cycleBadgeStyle,
    toggleDevMenu,
    navigate,
    openGame,
    openReleasesModal,
  } = useUiStore();
  const { games, launchGame, upsertCatalogGames } = useAppStore();

  const [search, setSearch] = useState("");
  const [remoteGames, setRemoteGames] = useState<Game[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const isLight = theme === "light";
  const accentIconClass = "accent-icon";

  // Raccourci clavier Ctrl+K / Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandOpen(!commandOpen);
      } else if (e.key === "Escape" && commandOpen) {
        setCommandOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [commandOpen, setCommandOpen]);

  // Fermeture au clic extérieur
  useEffect(() => {
    if (!commandOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setCommandOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [commandOpen, setCommandOpen]);

  // Focus auto à l'ouverture & reset à la fermeture
  useEffect(() => {
    if (commandOpen) {
      const id = window.requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(id);
    } else {
      setSearch("");
      setRemoteGames([]);
      setRemoteLoading(false);
    }
  }, [commandOpen]);

  // Recherche distante debouncée pour trouver n'importe quel jeu
  useEffect(() => {
    if (!commandOpen) return;
    const trimmed = search.trim();
    if (trimmed.length < 2) {
      setRemoteGames([]);
      setRemoteLoading(false);
      return;
    }

    const controller = new AbortController();
    setRemoteLoading(true);
    const timer = setTimeout(async () => {
      try {
        const results = await searchAnyGames(trimmed, 8, controller.signal);
        if (controller.signal.aborted) return;
        const merged = upsertCatalogGames(results);
        const localIds = new Set(games.map((g) => g.id));
        setRemoteGames(merged.filter((g) => !localIds.has(g.id)));
      } catch (err) {
        if ((err as Error).name !== "AbortError" && !controller.signal.aborted) {
          setRemoteGames([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setRemoteLoading(false);
        }
      }
    }, 280);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search, commandOpen, games, upsertCatalogGames]);

  const runAndClose = (fn: () => void) => {
    fn();
    setCommandOpen(false);
  };

  return (
    <div ref={containerRef} className="relative flex items-center">
      <Command className="relative flex items-center text-foreground">
        <motion.div
          initial={false}
          animate={{ width: commandOpen ? "20rem" : "1.75rem" }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className={`h-7 rounded-lg border transition-colors overflow-hidden flex items-center ${
            commandOpen
              ? "bg-content1 border-primary/50 shadow-sm"
              : "bg-content1 hover:bg-content2 border-transparent"
          }`}
        >
          {!commandOpen ? (
            <Tooltip content={t("search.tooltip")} placement="bottom">
              <button
                type="button"
                onClick={() => setCommandOpen(true)}
                aria-label={t("search.open")}
                className="w-full h-full flex items-center justify-center text-default-500 hover:text-foreground focus:outline-none"
              >
                <MagnifyingGlass weight="bold" size="0.95em" className={accentIconClass} />
              </button>
            </Tooltip>
          ) : (
            <div className="flex items-center gap-2 w-full h-full px-2">
              <MagnifyingGlass
                weight="bold"
                size="0.95em"
                className={`${accentIconClass} shrink-0`}
              />
              <Command.Input
                ref={inputRef}
                value={search}
                onValueChange={setSearch}
                placeholder={t("search.placeholder")}
                className="w-full min-w-0 bg-transparent text-xs text-foreground placeholder:text-default-400 focus:outline-none"
              />
              {remoteLoading && <Spinner size="sm" color="primary" className="scale-75 shrink-0" />}
              <button
                type="button"
                aria-label={search ? t("search.clear") : t("search.close")}
                onClick={() => {
                  if (search) {
                    setSearch("");
                    inputRef.current?.focus();
                  } else {
                    setCommandOpen(false);
                  }
                }}
                className="w-5 h-5 shrink-0 rounded-md flex items-center justify-center text-default-400 hover:text-foreground hover:bg-content2 transition-colors"
              >
                <X weight="bold" size="0.75em" />
              </button>
            </div>
          )}
        </motion.div>

        <AnimatePresence>
          {commandOpen && (
            <motion.div
              initial={{ opacity: 0, y: -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.98 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className="absolute left-0 top-full mt-2 w-[380px] sm:w-[440px] max-w-[calc(100vw-2rem)] z-50"
            >
              <div className="surface-card overflow-hidden shadow-2xl">
                <Command.List className="max-h-[400px] overflow-y-auto p-2 space-y-2">
                  <Command.Empty className="py-8 text-center text-xs text-default-500">
                    {remoteLoading
                      ? t("search.loadingRemote")
                      : t("search.empty")}
                  </Command.Empty>

                  <Command.Group
                    heading={t("search.group.library")}
                    className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-default-400"
                  >
                    {games.map((game) => (
                      <Command.Item
                        key={game.id}
                        value={`${game.title} ${game.developer} ${game.genres.join(" ")}`}
                        onSelect={() => runAndClose(() => openGame(game.id))}
                        className="flex items-center justify-between px-2.5 py-2 rounded-xl text-sm cursor-pointer aria-selected:bg-content2 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <GameController
                            weight="fill"
                            size="1.15em"
                            className={accentIconClass}
                          />
                          <span className="truncate font-medium">{game.title}</span>
                          <span className="text-xs text-default-400 truncate hidden sm:inline">
                            {game.developer}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            runAndClose(() =>
                              game.installed ? launchGame(game.id) : openReleasesModal(game.id)
                            );
                          }}
                          className="text-[11px] font-medium px-2 py-0.5 rounded-lg bg-content2 hover:bg-primary hover:text-primary-foreground flex items-center gap-1 transition-colors shrink-0"
                        >
                          {game.installed ? (
                            <>
                              <Play weight="fill" size="0.95em" />
                              {t("common.play")}
                            </>
                          ) : (
                            <>
                              <DownloadSimple weight="fill" size="0.95em" />
                              {t("nav.sources")}
                            </>
                          )}
                        </button>
                      </Command.Item>
                    ))}
                  </Command.Group>

                  {remoteGames.length > 0 && (
                    <Command.Group
                      heading={t("search.group.global")}
                      className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-default-400"
                    >
                      {remoteGames.map((game) => (
                        <Command.Item
                          key={game.id}
                          value={`${game.title} ${game.developer} ${search}`}
                          onSelect={() =>
                            runAndClose(() => {
                              upsertCatalogGames([game]);
                              openGame(game.id);
                            })
                          }
                          className="flex items-center justify-between px-2.5 py-2 rounded-xl text-sm cursor-pointer aria-selected:bg-content2 transition-colors"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {game.coverUrl ? (
                              <img
                                src={game.coverUrl}
                                alt={game.title}
                                className="w-6 h-8 rounded object-cover shrink-0 bg-content2"
                              />
                            ) : (
                              <Globe weight="fill" size="1.15em" className={accentIconClass} />
                            )}
                            <div className="min-w-0">
                              <div className="truncate font-medium">{game.title}</div>
                              <div className="text-[11px] text-default-400 truncate">
                                {game.developer} · {game.releaseYear}
                                {game.genres.length > 0
                                  ? ` · ${game.genres.slice(0, 2).join(", ")}`
                                  : ""}
                              </div>
                            </div>
                          </div>
                          <span className="text-[11px] font-medium px-2 py-0.5 rounded-lg bg-content2 text-default-500 shrink-0">
                            {t("search.details")}
                          </span>
                        </Command.Item>
                      ))}
                    </Command.Group>
                  )}

                  <Command.Group
                    heading={t("search.group.navigation")}
                    className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-default-400"
                  >
                    {[
                      { id: "home" as const, label: t("nav.home"), icon: House },
                      { id: "library" as const, label: t("nav.library"), icon: GameController },
                      { id: "catalog" as const, label: t("nav.catalog"), icon: Compass },
                      { id: "downloads" as const, label: t("nav.downloads"), icon: DownloadSimple },
                      { id: "sources" as const, label: t("nav.sources"), icon: LinkSimple },
                      { id: "settings" as const, label: t("nav.settings"), icon: GearSix },
                    ].map((nav) => {
                      const Icon = nav.icon;
                      return (
                        <Command.Item
                          key={nav.id}
                          value={`go aller ${nav.label}`}
                          onSelect={() => runAndClose(() => navigate(nav.id))}
                          className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm cursor-pointer aria-selected:bg-content2 transition-colors"
                        >
                          <Icon weight="fill" size="1.15em" className={accentIconClass} />
                          <span>{nav.label}</span>
                        </Command.Item>
                      );
                    })}
                  </Command.Group>

                  <Command.Group
                    heading={t("search.group.appearance")}
                    className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-default-400"
                  >
                    <Command.Item
                      value="theme clair sombre dark light"
                      onSelect={() => runAndClose(toggleTheme)}
                      className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm cursor-pointer aria-selected:bg-content2 transition-colors"
                    >
                      {isLight ? (
                        <Moon weight="fill" size="1.15em" className={accentIconClass} />
                      ) : (
                        <Sun weight="fill" size="1.15em" className={accentIconClass} />
                      )}
                      <span>{t("search.toggleTheme")}</span>
                    </Command.Item>
                    <Command.Item
                      value="style carte reflet biseau pur linear bezel tonal card"
                      onSelect={() => runAndClose(cycleCardStyle)}
                      className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm cursor-pointer aria-selected:bg-content2 transition-colors"
                    >
                      <Stack weight="fill" size="1.15em" className={accentIconClass} />
                      <span>{t("search.cycleCardStyle")}</span>
                    </Command.Item>
                    <Command.Item
                      value="style badge chip dot hairline squircle glass pill"
                      onSelect={() => runAndClose(cycleBadgeStyle)}
                      className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm cursor-pointer aria-selected:bg-content2 transition-colors"
                    >
                      <Tag weight="fill" size="1.15em" className={accentIconClass} />
                      <span>{t("search.cycleBadgeStyle")}</span>
                    </Command.Item>
                    {!isTauri() && (
                      <Command.Item
                        value="dev menu ui switcher debug"
                        onSelect={() => runAndClose(toggleDevMenu)}
                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm cursor-pointer aria-selected:bg-content2 transition-colors"
                      >
                        <Code weight="fill" size="1.15em" className={accentIconClass} />
                        <span>{t("search.toggleDevMenu")}</span>
                      </Command.Item>
                    )}
                  </Command.Group>
                </Command.List>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </Command>
    </div>
  );
}
