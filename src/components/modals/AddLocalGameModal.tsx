import { useEffect, useMemo, useState } from "react";
import {
  Button,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Tab,
  Tabs,
} from "@heroui/react";
import {
  Check,
  CheckCircle,
  DownloadSimple,
  FolderOpen,
  FolderSimplePlus,
  GameController,
  MagnifyingGlass,
  Plus,
  Sparkle,
} from "@phosphor-icons/react";
import { GAME_SOURCES } from "@/components/ui/SourceBadge";
import { resolveMetadataForTitle, steamCoverUrl } from "@/services/catalogApi";
import { useUiStore } from "@/stores/useUiStore";
import { useAppStore } from "@/stores/useAppStore";
import { useTranslation } from "@/lib/i18n";
import { formatBytes } from "@/lib/format";
import {
  isTauri,
  nativeScanGamesFolder,
  nativeScanLauncherGames,
  onScanProgress,
  pickDirectory,
  pickExecutableFile,
  type DetectedGame,
  type LauncherSource,
  type ScanProgressPayload,
} from "@/services/tauriBridge";

const LAUNCHER_IDS: LauncherSource[] = [
  "steam",
  "gog",
  "epic",
  "riot",
  "ubisoft",
  "ea",
];

const DEV_MOCK_LAUNCHER_GAMES: Record<LauncherSource, DetectedGame[]> = {
  steam: [
    {
      title: "Hades II",
      installPath: "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Hades II",
      exePath: "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Hades II\\Ship\\Hades2.exe",
      diskSizeBytes: 11_400_000_000,
      source: "steam",
      steamAppId: 1145350,
    },
    {
      title: "Balatro",
      installPath: "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Balatro",
      exePath: "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Balatro\\Balatro.exe",
      diskSizeBytes: 185_000_000,
      source: "steam",
      steamAppId: 2379780,
    },
    {
      title: "Counter-Strike 2",
      installPath: "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive",
      exePath: "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64\\cs2.exe",
      diskSizeBytes: 42_800_000_000,
      source: "steam",
      steamAppId: 730,
    },
  ],
  gog: [
    {
      title: "The Witcher 3: Wild Hunt",
      installPath: "C:\\GOG Games\\The Witcher 3 Wild Hunt GOTY",
      exePath: "C:\\GOG Games\\The Witcher 3 Wild Hunt GOTY\\bin\\x64_dx12\\witcher3.exe",
      diskSizeBytes: 58_200_000_000,
      source: "gog",
    },
    {
      title: "Disco Elysium - The Final Cut",
      installPath: "C:\\GOG Games\\Disco Elysium",
      exePath: "C:\\GOG Games\\Disco Elysium\\disco.exe",
      diskSizeBytes: 9_800_000_000,
      source: "gog",
    },
  ],
  epic: [
    {
      title: "Fortnite",
      installPath: "G:\\Epic Games\\Fortnite",
      exePath: "G:\\Epic Games\\Fortnite\\FortniteGame\\Binaries\\Win64\\FortniteClient-Win64-Shipping.exe",
      diskSizeBytes: 68_400_000_000,
      source: "epic",
    },
    {
      title: "Rocket League",
      installPath: "G:\\Epic Games\\rocketleague",
      exePath: "G:\\Epic Games\\rocketleague\\Binaries\\Win64\\RocketLeague.exe",
      diskSizeBytes: 31_200_000_000,
      source: "epic",
    },
    {
      title: "Grand Theft Auto V",
      installPath: "G:\\Epic Games\\GTAV",
      exePath: "G:\\Epic Games\\GTAV\\GTA5.exe",
      diskSizeBytes: 112_600_000_000,
      source: "epic",
    },
  ],
  riot: [
    {
      title: "VALORANT",
      installPath: "C:\\Riot Games\\VALORANT\\live",
      exePath: "C:\\Riot Games\\VALORANT\\live\\VALORANT.exe",
      diskSizeBytes: 48_900_000_000,
      source: "riot",
    },
    {
      title: "League of Legends",
      installPath: "C:\\Riot Games\\League of Legends",
      exePath: "C:\\Riot Games\\League of Legends\\LeagueClient.exe",
      diskSizeBytes: 24_600_000_000,
      source: "riot",
    },
  ],
  ubisoft: [
    {
      title: "Assassin's Creed Mirage",
      installPath: "C:\\Program Files (x86)\\Ubisoft\\Ubisoft Game Launcher\\games\\Assassin's Creed Mirage",
      exePath: "C:\\Program Files (x86)\\Ubisoft\\Ubisoft Game Launcher\\games\\Assassin's Creed Mirage\\ACMirage.exe",
      diskSizeBytes: 41_300_000_000,
      source: "ubisoft",
    },
  ],
  ea: [
    {
      title: "Star Wars Jedi: Survivor",
      installPath: "D:\\EA Games\\Jedi Survivor",
      exePath: "D:\\EA Games\\Jedi Survivor\\SwGame\\Binaries\\Win64\\JediSurvivor.exe",
      diskSizeBytes: 138_400_000_000,
      source: "ea",
    },
  ],
};

function buildDevMockFolderGames(folderPath: string): DetectedGame[] {
  const base = folderPath.trim().replace(/[\\/]+$/, "") || "D:\\Games";
  return [
    {
      title: "Hollow Knight",
      installPath: `${base}\\Hollow Knight`,
      exePath: `${base}\\Hollow Knight\\hollow_knight.exe`,
      diskSizeBytes: 9_100_000_000,
      source: "local",
    },
    {
      title: "Celeste",
      installPath: `${base}\\Celeste`,
      exePath: `${base}\\Celeste\\Celeste.exe`,
      diskSizeBytes: 1_240_000_000,
      source: "local",
    },
    {
      title: "Outer Wilds",
      installPath: `${base}\\Outer Wilds`,
      exePath: `${base}\\Outer Wilds\\OuterWilds.exe`,
      diskSizeBytes: 8_650_000_000,
      source: "local",
    },
    {
      title: "Clair Obscur: Expedition 33",
      installPath: `${base}\\Clair Obscur Expedition 33`,
      exePath: `${base}\\Clair Obscur Expedition 33\\Sandfall\\Binaries\\Win64\\Sandfall-Win64-Shipping.exe`,
      diskSizeBytes: 44_700_000_000,
      source: "local",
    },
  ];
}

function getItemKey(item: DetectedGame): string {
  return `${item.source ?? "local"}::${item.exePath.toLowerCase()}::${item.title.toLowerCase()}`;
}

export function AddLocalGameModal() {
  const { addGameModalOpen, addGameModalTab, setAddGameModalOpen } = useUiStore();
  const { t, locale } = useTranslation();
  const { games, addLocalGame, importScannedGames, settings } = useAppStore();

  const [tab, setTab] = useState<"launchers" | "folder" | "manual">(addGameModalTab);

  // Manual tab state
  const [title, setTitle] = useState("");
  const [exePath, setExePath] = useState("D:\\Games\\MonJeu\\game.exe");
  const [sizeGb, setSizeGb] = useState("24.5");

  // Launcher & Folder scan state
  const [activeLauncher, setActiveLauncher] = useState<LauncherSource | "all" | null>(null);
  const [folderPath, setFolderPath] = useState(settings.defaultDownloadDir || "D:\\Games");
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScanProgressPayload | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [hasScanned, setHasScanned] = useState(false);
  const [detected, setDetected] = useState<DetectedGame[]>([]);
  const [coverByKey, setCoverByKey] = useState<Record<string, string>>({});
  const [failedCovers, setFailedCovers] = useState<Set<string>>(new Set());
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");

  const accentIconClass = "accent-icon";

  useEffect(() => {
    if (addGameModalOpen) {
      setTab(addGameModalTab);
      setScanError(null);
    }
  }, [addGameModalOpen, addGameModalTab]);

  useEffect(() => {
    if (!addGameModalOpen || !isTauri()) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    void onScanProgress((payload) => {
      if (active) setScanProgress(payload);
    }).then((fn) => {
      if (!active) {
        fn?.();
      } else {
        unlisten = fn;
      }
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [addGameModalOpen]);

  const existingKeys = useMemo(() => {
    const exes = new Set(games.map((g) => g.exePath?.toLowerCase()).filter(Boolean));
    const titles = new Set(games.map((g) => g.title.trim().toLowerCase()));
    return { exes, titles };
  }, [games]);

  const isAlreadyInLibrary = (item: DetectedGame) =>
    existingKeys.exes.has(item.exePath.toLowerCase()) ||
    existingKeys.titles.has(item.title.trim().toLowerCase());

  const resetScanState = () => {
    setDetected([]);
    setCoverByKey({});
    setFailedCovers(new Set());
    setSelectedKeys(new Set());
    setHasScanned(false);
    setScanError(null);
    setScanProgress(null);
    setSearchQuery("");
    setActiveLauncher(null);
  };

  // Résolution légère des jaquettes des jeux détectés (instantané pour Steam, async sinon)
  useEffect(() => {
    if (!addGameModalOpen || detected.length === 0) return;
    let cancelled = false;
    const initial: Record<string, string> = {};
    const toFetch: DetectedGame[] = [];

    for (const item of detected) {
      const key = getItemKey(item);
      if (item.steamAppId && item.steamAppId > 0) {
        initial[key] = steamCoverUrl(item.steamAppId);
        continue;
      }
      const existing = games.find(
        (g) => g.title.trim().toLowerCase() === item.title.trim().toLowerCase() && g.coverUrl
      );
      if (existing?.coverUrl) {
        initial[key] = existing.coverUrl;
        continue;
      }
      toFetch.push(item);
    }

    if (Object.keys(initial).length > 0) {
      setCoverByKey((prev) => ({ ...prev, ...initial }));
    }

    if (toFetch.length === 0) return;

    const controller = new AbortController();
    void (async () => {
      for (const item of toFetch) {
        if (cancelled) return;
        const key = getItemKey(item);
        const meta = await resolveMetadataForTitle(
          item.title,
          item.source,
          undefined,
          controller.signal
        ).catch(() => null);
        if (cancelled) return;
        if (meta?.coverUrl) {
          setCoverByKey((prev) => ({ ...prev, [key]: meta.coverUrl! }));
        }
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [addGameModalOpen, detected, games]);

  const applyDetectedResults = (items: DetectedGame[]) => {
    setDetected(items);
    setHasScanned(true);
    const nextSelected = new Set<string>();
    for (const item of items) {
      if (!isAlreadyInLibrary(item)) {
        nextSelected.add(getItemKey(item));
      }
    }
    setSelectedKeys(nextSelected);
  };

  const simulateDevProgress = async (steps: Array<{ label: string; found: number }>) => {
    const total = Math.max(steps.length, 1);
    for (let i = 0; i < steps.length; i++) {
      setScanProgress({
        percent: Math.round(((i + 1) / total) * 100),
        current: i + 1,
        total,
        label: steps[i].label,
        foundCount: steps[i].found,
      });
      await new Promise((r) => setTimeout(r, 110));
    }
  };

  const handleScanLauncher = async (launcher: LauncherSource | "all") => {
    setActiveLauncher(launcher);
    setScanning(true);
    setScanError(null);
    setSearchQuery("");
    const startLabel =
      launcher === "all"
        ? t("addGame.scanning")
        : `Scan ${GAME_SOURCES[launcher].label}…`;
    setScanProgress({
      percent: 5,
      current: 0,
      total: launcher === "all" ? LAUNCHER_IDS.length : 1,
      label: startLabel,
      foundCount: 0,
    });

    try {
      if (isTauri()) {
        const results = await nativeScanLauncherGames(launcher);
        applyDetectedResults(results);
      } else {
        const results =
          launcher === "all"
            ? LAUNCHER_IDS.flatMap((id) => DEV_MOCK_LAUNCHER_GAMES[id])
            : DEV_MOCK_LAUNCHER_GAMES[launcher];
        const steps =
          launcher === "all"
            ? LAUNCHER_IDS.map((id, idx) => ({
                label: `Scan ${GAME_SOURCES[id].label}…`,
                found: LAUNCHER_IDS.slice(0, idx + 1).reduce(
                  (acc, k) => acc + DEV_MOCK_LAUNCHER_GAMES[k].length,
                  0
                ),
              }))
            : results.map((g, idx) => ({
                label: `${GAME_SOURCES[launcher].label} — ${g.title}`,
                found: idx + 1,
              }));
        await simulateDevProgress(steps);
        applyDetectedResults(results);
      }
    } catch (err) {
      setScanError(err instanceof Error ? err.message : "Échec du scan du launcher.");
      setDetected([]);
      setSelectedKeys(new Set());
      setHasScanned(true);
    } finally {
      setScanning(false);
    }
  };

  const handleScanFolder = async (overridePath?: string) => {
    const target = (overridePath ?? folderPath).trim();
    if (!target) return;
    setScanning(true);
    setScanError(null);
    setSearchQuery("");
    setScanProgress({
      percent: 5,
      current: 0,
      total: 1,
      label: target,
      foundCount: 0,
    });

    try {
      if (isTauri()) {
        const results = await nativeScanGamesFolder(target);
        applyDetectedResults(results);
      } else {
        const mockGames = buildDevMockFolderGames(target);
        await simulateDevProgress(
          mockGames.map((g, idx) => ({
            label: `${target} — ${g.title}`,
            found: idx + 1,
          }))
        );
        applyDetectedResults(mockGames);
      }
    } catch (err) {
      setScanError(err instanceof Error ? err.message : "Échec du scan du dossier.");
      setDetected([]);
      setSelectedKeys(new Set());
      setHasScanned(true);
    } finally {
      setScanning(false);
    }
  };

  const handleBrowseFolder = async () => {
    const picked = await pickDirectory(folderPath || undefined);
    if (!picked) return;
    setFolderPath(picked);
    void handleScanFolder(picked);
  };

  const filteredDetected = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return detected;
    return detected.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.installPath.toLowerCase().includes(q)
    );
  }, [detected, searchQuery]);

  const selectableItems = useMemo(
    () => detected.filter((item) => !isAlreadyInLibrary(item)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [detected, existingKeys]
  );

  const allSelected =
    selectableItems.length > 0 &&
    selectableItems.every((item) => selectedKeys.has(getItemKey(item)));

  const toggleSelectItem = (item: DetectedGame) => {
    if (isAlreadyInLibrary(item)) return;
    const key = getItemKey(item);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedKeys(new Set());
    } else {
      setSelectedKeys(new Set(selectableItems.map(getItemKey)));
    }
  };

  const handleImportSelected = (onClose: () => void) => {
    const toImport = detected.filter(
      (item) => selectedKeys.has(getItemKey(item)) && !isAlreadyInLibrary(item)
    );
    if (toImport.length === 0) return;
    importScannedGames(toImport);
    resetScanState();
    onClose();
  };

  const handleManualSubmit = (onClose: () => void) => {
    if (!title.trim() || !exePath.trim()) return;
    addLocalGame({
      title: title.trim(),
      exePath: exePath.trim(),
      diskSizeGb: Math.max(0.1, Number(sizeGb) || 10),
      source: "local",
    });
    setTitle("");
    onClose();
  };

  const renderDetectedList = () => {
    if (scanning) {
      const pct = Math.max(0, Math.min(100, scanProgress?.percent ?? 0));
      return (
        <div className="surface-subcard rounded-xl p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-foreground truncate">
              {scanProgress?.label || t("addGame.scanning")}
            </span>
            <span className="text-xs font-mono tabular-nums font-semibold text-primary shrink-0">
              {pct}%
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-content3/80 overflow-hidden">
            <div
              className="h-full rounded-full bg-primary transition-all duration-200 ease-out"
              style={{ width: `${Math.max(4, pct)}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-default-400">
            <span>{t("addGame.scanning")}</span>
            {scanProgress && scanProgress.foundCount > 0 && (
              <span className="font-mono tabular-nums">
                {t("addGame.scanFoundSoFar", { count: scanProgress.foundCount })}
              </span>
            )}
          </div>
        </div>
      );
    }

    if (scanError) {
      return (
        <div className="rounded-xl bg-danger/10 px-3.5 py-2.5 text-xs text-danger">
          {scanError}
        </div>
      );
    }

    if (!hasScanned) {
      return (
        <div className="surface-subcard rounded-xl px-4 py-6 text-center text-xs text-default-500">
          {tab === "launchers"
            ? t("addGame.launcherHint")
            : t("addGame.folderHint")}
        </div>
      );
    }

    if (detected.length === 0) {
      return (
        <div className="surface-subcard rounded-xl px-4 py-6 text-center text-xs text-default-500">
          {t("addGame.noGamesFound")}
        </div>
      );
    }

    return (
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <span className="text-xs font-medium text-default-500">
            {t("addGame.detectedCount", { count: detected.length })}
          </span>
          {selectableItems.length > 0 && (
            <button
              type="button"
              onClick={toggleSelectAll}
              className="text-xs font-medium text-primary hover:opacity-80 transition-opacity"
            >
              {allSelected ? t("addGame.deselectAll") : t("addGame.selectAll")}
            </button>
          )}
        </div>

        {detected.length > 4 && (
          <Input
            size="sm"
            variant="flat"
            placeholder={t("addGame.searchDetected")}
            value={searchQuery}
            onValueChange={setSearchQuery}
            startContent={
              <MagnifyingGlass size="1em" className="text-default-400" />
            }
          />
        )}

        <div className="surface-subcard rounded-xl overflow-hidden max-h-64 overflow-y-auto divide-y divide-divider/50">
          {filteredDetected.map((item) => {
            const key = getItemKey(item);
            const already = isAlreadyInLibrary(item);
            const checked = !already && selectedKeys.has(key);
            return (
              <div
                key={key}
                role="button"
                tabIndex={already ? -1 : 0}
                onClick={() => toggleSelectItem(item)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    toggleSelectItem(item);
                  }
                }}
                className={`px-3.5 py-2.5 flex items-center gap-3 transition-colors ${
                  already
                    ? "opacity-50 cursor-not-allowed"
                    : checked
                      ? "bg-primary/[0.08] hover:bg-primary/[0.12] cursor-pointer"
                      : "hover:bg-content2/50 cursor-pointer"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`w-4 h-4 rounded-md shrink-0 flex items-center justify-center transition-colors ${
                    already
                      ? "bg-success/15 text-success"
                      : checked
                        ? "bg-primary text-primary-foreground"
                        : "bg-content3/90 text-transparent"
                  }`}
                >
                  <Check weight="bold" size="0.72rem" />
                </span>

                <div className="w-8 h-10 rounded-md overflow-hidden bg-content2 shrink-0 flex items-center justify-center">
                  {coverByKey[key] && !failedCovers.has(key) ? (
                    <img
                      src={coverByKey[key]}
                      alt={item.title}
                      loading="lazy"
                      decoding="async"
                      onError={() =>
                        setFailedCovers((prev) => new Set(prev).add(key))
                      }
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <GameController
                      weight="fill"
                      size="1em"
                      className="text-default-400"
                    />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[13px] font-semibold text-foreground truncate">
                      {item.title}
                    </span>
                    {item.source && item.source !== "local" && (
                      <span
                        title={GAME_SOURCES[item.source].label}
                        aria-label={GAME_SOURCES[item.source].label}
                        className="inline-flex items-center justify-center w-4 h-4 shrink-0 [&>img]:w-3.5 [&>img]:h-3.5 [&>svg]:w-3.5 [&>svg]:h-3.5"
                      >
                        {GAME_SOURCES[item.source].icon}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-mono text-default-400 truncate mt-0.5">
                    {item.installPath}
                  </p>
                </div>

                <div className="shrink-0 text-right">
                  {already ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-success">
                      <CheckCircle weight="fill" size="1.1em" />
                      {t("addGame.alreadyAdded")}
                    </span>
                  ) : (
                    <span className="text-[11px] font-mono tabular-nums text-default-500">
                      {formatBytes(item.diskSizeBytes, locale)}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {!isTauri() && (
          <p className="text-[10px] text-default-400 px-0.5">
            {t("addGame.devMockHint")}
          </p>
        )}
      </div>
    );
  };

  return (
    <Modal
      isOpen={addGameModalOpen}
      onOpenChange={(open) => {
        if (!open) resetScanState();
        setAddGameModalOpen(open);
      }}
      size="lg"
      placement="center"
      backdrop="blur"
      scrollBehavior="inside"
      classNames={{
        base: "surface-card text-foreground",
        header: "border-b border-divider",
        footer: "border-t border-divider",
        closeButton: "hover:bg-content2 text-default-500 hover:text-foreground transition-colors",
      }}
    >
      <ModalContent>
        {(onClose) => (
          <>
            <ModalHeader className="text-base font-semibold">
              {t("addGame.title")}
            </ModalHeader>

            <ModalBody className="py-4 space-y-4">
              <Tabs
                size="sm"
                fullWidth
                selectedKey={tab}
                onSelectionChange={(k) => {
                  setTab(k as "launchers" | "folder" | "manual");
                  resetScanState();
                }}
                classNames={{
                  tabList: "bg-content2/80 p-1 rounded-xl",
                }}
              >
                <Tab
                  key="launchers"
                  title={
                    <div className="flex items-center gap-1.5">
                      <Sparkle weight="fill" size="1em" />
                      <span>{t("addGame.tab.launchers")}</span>
                    </div>
                  }
                />
                <Tab
                  key="folder"
                  title={
                    <div className="flex items-center gap-1.5">
                      <FolderSimplePlus weight="fill" size="1em" />
                      <span>{t("addGame.tab.folder")}</span>
                    </div>
                  }
                />
                <Tab
                  key="manual"
                  title={
                    <div className="flex items-center gap-1.5">
                      <GameController weight="fill" size="1em" />
                      <span>{t("addGame.tab.manual")}</span>
                    </div>
                  }
                />
              </Tabs>

              {tab === "launchers" && (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    {LAUNCHER_IDS.map((id) => {
                      const meta = GAME_SOURCES[id];
                      const active = activeLauncher === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          disabled={scanning}
                          onClick={() => void handleScanLauncher(id)}
                          className={`surface-subcard flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition-all ${
                            active
                              ? "ring-1 ring-primary/60 bg-primary/10 text-foreground"
                              : "text-default-600 hover:text-foreground hover:bg-content2/80"
                          } disabled:opacity-50`}
                        >
                          <span className="inline-flex items-center justify-center w-[18px] h-[18px] shrink-0 [&>img]:w-[18px] [&>img]:h-[18px] [&>svg]:w-[18px] [&>svg]:h-[18px]">
                            {meta.icon}
                          </span>
                          <span className="truncate">{meta.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>

                  <Button
                    size="sm"
                    variant="flat"
                    color="primary"
                    fullWidth
                    isDisabled={scanning}
                    onPress={() => void handleScanLauncher("all")}
                    startContent={<MagnifyingGlass weight="bold" size="1.05em" />}
                  >
                    {t("addGame.scanAll")}
                  </Button>

                  {renderDetectedList()}
                </div>
              )}

              {tab === "folder" && (
                <div className="space-y-3">
                  <div className="flex items-end gap-2">
                    <Input
                      label={t("addGame.folderLabel")}
                      placeholder={t("addGame.folderPlaceholder")}
                      variant="flat"
                      value={folderPath}
                      onValueChange={setFolderPath}
                      className="flex-1"
                      classNames={{ input: "font-mono text-xs" }}
                      startContent={
                        <FolderOpen
                          weight="fill"
                          size="1.15em"
                          className={accentIconClass}
                        />
                      }
                    />
                    {isTauri() && (
                      <Button
                        size="sm"
                        variant="flat"
                        className="h-14 shrink-0"
                        onPress={() => void handleBrowseFolder()}
                      >
                        {t("addGame.browse")}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      color="primary"
                      className="h-14 shrink-0 font-medium"
                      isDisabled={scanning || !folderPath.trim()}
                      onPress={() => void handleScanFolder()}
                      startContent={<MagnifyingGlass weight="bold" size="1.05em" />}
                    >
                      {t("addGame.scan")}
                    </Button>
                  </div>

                  {renderDetectedList()}
                </div>
              )}

              {tab === "manual" && (
                <div className="space-y-3">
                  <Input
                    label={t("addGame.nameLabel")}
                    variant="flat"
                    placeholder={t("addGame.namePlaceholder")}
                    value={title}
                    onValueChange={setTitle}
                    startContent={
                      <GameController
                        weight="fill"
                        size="1.15em"
                        className={accentIconClass}
                      />
                    }
                  />
                  <div className="flex items-end gap-2">
                    <Input
                      label={t("addGame.exeLabel")}
                      variant="flat"
                      value={exePath}
                      onValueChange={setExePath}
                      className="flex-1"
                      classNames={{ input: "font-mono text-xs" }}
                      startContent={
                        <FolderOpen
                          weight="fill"
                          size="1.15em"
                          className={accentIconClass}
                        />
                      }
                    />
                    {isTauri() && (
                      <Button
                        size="sm"
                        variant="flat"
                        className="h-14 shrink-0"
                        onPress={() => {
                          void pickExecutableFile().then((picked) => {
                            if (!picked) return;
                            setExePath(picked);
                            if (!title.trim()) {
                              const parts = picked.split(/[\\/]/);
                              const guess =
                                parts.length >= 2
                                  ? parts[parts.length - 2]
                                  : parts[0];
                              if (guess) setTitle(guess.replace(/\.exe$/i, ""));
                            }
                          });
                        }}
                      >
                        {t("addGame.browse")}
                      </Button>
                    )}
                  </div>
                  <Input
                    label={t("addGame.sizeLabel")}
                    variant="flat"
                    type="number"
                    value={sizeGb}
                    onValueChange={setSizeGb}
                    classNames={{ input: "font-mono tabular-nums" }}
                  />
                </div>
              )}
            </ModalBody>

            <ModalFooter>
              <Button size="sm" variant="flat" onPress={onClose}>
                {t("common.cancel")}
              </Button>
              {tab === "manual" ? (
                <Button
                  size="sm"
                  color="primary"
                  isDisabled={!title.trim() || !exePath.trim()}
                  onPress={() => handleManualSubmit(onClose)}
                  startContent={
                    <Plus
                      weight="fill"
                      size="1.1em"
                      className="text-primary-foreground"
                    />
                  }
                >
                  {t("addGame.submit")}
                </Button>
              ) : (
                <Button
                  size="sm"
                  color="primary"
                  isDisabled={selectedKeys.size === 0 || scanning}
                  onPress={() => handleImportSelected(onClose)}
                  startContent={
                    <DownloadSimple
                      weight="fill"
                      size="1.1em"
                      className="text-primary-foreground"
                    />
                  }
                >
                  {t("addGame.importSelected", { count: selectedKeys.size })}
                </Button>
              )}
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}
