import { useEffect, useState } from "react";
import { Command } from "cmdk";
import { Spinner } from "@heroui/react";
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
} from "@phosphor-icons/react";
import { useUiStore } from "@/stores/useUiStore";
import { useAppStore } from "@/stores/useAppStore";
import { useTranslation } from "@/lib/i18n";
import {
  SETTINGS_SEARCH_INDEX,
  getSectionDef,
} from "@/components/settings/settingsRegistry";
import { searchAnyGames } from "@/services/catalogApi";
import { isTauri } from "@/services/tauriBridge";
import type { Game } from "@/types/gmcl";

export function CommandPalette() {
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
    openSettingsSection,
  } = useUiStore();
  const { games, launchGame, upsertCatalogGames } = useAppStore();
  const { t } = useTranslation();

  const [search, setSearch] = useState("");
  const [remoteGames, setRemoteGames] = useState<Game[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);

  const isLight = theme === "light";
  const accentIconClass = "accent-icon";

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

  useEffect(() => {
    if (!commandOpen) {
      setSearch("");
      setRemoteGames([]);
      setRemoteLoading(false);
    }
  }, [commandOpen]);

  // Recherche distante debouncée pour trouver n'importe quel jeu (plug-and-play)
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
        const merged = upsertCatalogGames(results);
        const localIds = new Set(games.map((g) => g.id));
        setRemoteGames(merged.filter((g) => !localIds.has(g.id)));
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setRemoteGames([]);
        }
      } finally {
        setRemoteLoading(false);
      }
    }, 280);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search, commandOpen, games, upsertCatalogGames]);

  if (!commandOpen) return null;

  const runAndClose = (fn: () => void) => {
    fn();
    setCommandOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] px-4 bg-black/55 backdrop-blur-sm"
      onClick={() => setCommandOpen(false)}
    >
      <div
        className="w-full max-w-xl surface-card overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <Command className="flex flex-col text-foreground">
          <div className="flex items-center gap-2.5 px-4 h-12 border-b border-divider">
            <MagnifyingGlass weight="fill" size="1.2em" className={accentIconClass} />
            <Command.Input
              autoFocus
              value={search}
              onValueChange={setSearch}
              placeholder="Rechercher n'importe quel jeu, lancer, naviguer..."
              className="w-full bg-transparent text-sm text-foreground placeholder:text-default-400 focus:outline-none"
            />
            {remoteLoading && <Spinner size="sm" color="primary" />}
            <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-content2 text-default-500">
              ESC
            </kbd>
          </div>

          <Command.List className="max-h-[420px] overflow-y-auto p-2 space-y-2">
            <Command.Empty className="py-8 text-center text-xs text-default-500">
              {remoteLoading
                ? "Recherche dans le catalogue mondial..."
                : "Aucun résultat trouvé."}
            </Command.Empty>

            <Command.Group
              heading="Bibliothèque"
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
                        Jouer
                      </>
                    ) : (
                      <>
                        <DownloadSimple weight="fill" size="0.95em" />
                        Sources
                      </>
                    )}
                  </button>
                </Command.Item>
              ))}
            </Command.Group>

            {remoteGames.length > 0 && (
              <Command.Group
                heading="Catalogue mondial"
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
                          {game.genres.length > 0 ? ` · ${game.genres.slice(0, 2).join(", ")}` : ""}
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-lg bg-content2 text-default-500 shrink-0">
                      Fiche
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            <Command.Group
              heading="Navigation"
              className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-default-400"
            >
              {[
                { id: "home" as const, label: "Accueil", icon: House },
                { id: "library" as const, label: "Bibliothèque", icon: GameController },
                { id: "catalog" as const, label: "Catalogue", icon: Compass },
                { id: "downloads" as const, label: "Téléchargements", icon: DownloadSimple },
                { id: "sources" as const, label: "Sources", icon: LinkSimple },
                { id: "settings" as const, label: "Paramètres", icon: GearSix },
              ].map((nav) => {
                const Icon = nav.icon;
                return (
                  <Command.Item
                    key={nav.id}
                    value={`aller ${nav.label}`}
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
              heading={t("settings.title")}
              className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-default-400"
            >
              {SETTINGS_SEARCH_INDEX.map((entry) => {
                const sec = getSectionDef(entry.section);
                const Icon = sec.icon;
                const title = t(entry.titleKey);
                const secLabel = t(sec.labelKey);
                return (
                  <Command.Item
                    key={entry.id}
                    value={`settings parametres ${title} ${secLabel} ${entry.keywords.join(" ")}`}
                    onSelect={() =>
                      runAndClose(() => openSettingsSection(entry.section, entry.id))
                    }
                    className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-sm cursor-pointer aria-selected:bg-content2 transition-colors"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon weight="fill" size="1.15em" className={`${accentIconClass} shrink-0`} />
                      <span className="truncate">{title}</span>
                    </span>
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-content2 text-default-500 shrink-0">
                      {secLabel}
                    </span>
                  </Command.Item>
                );
              })}
            </Command.Group>

            <Command.Group
              heading="Apparence"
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
                <span>Basculer le thème Clair / Sombre</span>
              </Command.Item>
              <Command.Item
                value="style carte reflet biseau pur linear bezel tonal"
                onSelect={() => runAndClose(cycleCardStyle)}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm cursor-pointer aria-selected:bg-content2 transition-colors"
              >
                <Stack weight="fill" size="1.15em" className={accentIconClass} />
                <span>Changer le style de carte (Reflet / Biseau / Pur)</span>
              </Command.Item>
              <Command.Item
                value="style badge chip dot hairline squircle glass pill"
                onSelect={() => runAndClose(cycleBadgeStyle)}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm cursor-pointer aria-selected:bg-content2 transition-colors"
              >
                <Tag weight="fill" size="1.15em" className={accentIconClass} />
                <span>Changer le style des badges (6 styles)</span>
              </Command.Item>
              {!isTauri() && (
                <Command.Item
                  value="dev menu ui switcher debug"
                  onSelect={() => runAndClose(toggleDevMenu)}
                  className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-sm cursor-pointer aria-selected:bg-content2 transition-colors"
                >
                  <Code weight="fill" size="1.15em" className={accentIconClass} />
                  <span>Ouvrir / fermer le Dev Menu (Ctrl+Shift+D)</span>
                </Command.Item>
              )}
            </Command.Group>
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
