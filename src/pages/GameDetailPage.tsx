import { useEffect, useRef, useState } from "react";
import {
  Button,
  Card,
  CardBody,
  Checkbox,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Spinner,
  Tab,
  Tabs,
} from "@heroui/react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SourceBadge } from "@/components/ui/SourceBadge";
import { GameMediaGallery } from "@/components/game/GameMediaGallery";
import { GameSavesCard } from "@/components/game/GameSavesCard";
import { ArtworkPickerModal } from "@/components/modals/ArtworkPickerModal";
import { getSourceColor } from "@/lib/sourceColor";
import { fetchSteamGameDetails, resolveGameHeroUrl } from "@/services/catalogApi";
import { useGameReleases } from "@/hooks/useGameReleases";
import {
  getFreeToPlayDownloadUrl,
  getFreeToPlayStoreLabel,
  isGameFreeToPlay,
  openExternalUrl,
} from "@/lib/freeToPlay";
import { isTauri, pickDirectory, pickExecutableFile } from "@/services/tauriBridge";
import {
  ArrowSquareOut,
  Clock,
  DownloadSimple,
  FolderOpen,
  HardDrive,
  Images,
  Lightning,
  LinkSimple,
  Play,
  Star,
  Trash,
} from "@phosphor-icons/react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAppStore } from "@/stores/useAppStore";
import { useUiStore } from "@/stores/useUiStore";
import { getColorTheme } from "@/lib/themes";
import { formatBytes, formatPlaytime, formatRelativeDate } from "@/lib/format";
import { useTranslation } from "@/lib/i18n";

export function GameDetailPage() {
  const { t, locale } = useTranslation();
  const { selectedGameId, navigate, openReleasesModal, theme, colorTheme } = useUiStore();
  const {
    games,
    catalogCache,
    patchCatalogGame,
    launchGame,
    stopGame,
    toggleFavorite,
    startDownload,
    runningGameId,
    setGameLocation,
    removeGame,
  } = useAppStore();
  const [activeTab, setActiveTab] = useState("overview");
  const [mediaLoading, setMediaLoading] = useState(false);
  const lastDetailsKeyRef = useRef<string | null>(null);
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [installPathInput, setInstallPathInput] = useState("");
  const [exePathInput, setExePathInput] = useState("");
  const [uninstallModalOpen, setUninstallModalOpen] = useState(false);
  const [artworkModalOpen, setArtworkModalOpen] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [uninstalling, setUninstalling] = useState(false);
  const [uninstallError, setUninstallError] = useState<string | null>(null);
  const exePickerRef = useRef<HTMLInputElement | null>(null);

  const isLight = theme === "light";
  const accentIconClass = "accent-icon";
  const palette = getColorTheme(colorTheme)[theme];
  const game =
    games.find((g) => g.id === selectedGameId) ??
    (selectedGameId ? catalogCache[selectedGameId] : undefined) ??
    games[0];
  const { releases, loading: releasesLoading, hasSyncedSources } = useGameReleases(game);

  // Enrichissement automatique en français (synopsis, studio, genres, année, captures & vidéos) via Steam Store
  useEffect(() => {
    setLogoError(false);
  }, [game?.id, game?.logoUrl]);

  useEffect(() => {
    if (!game || !game.steamAppId) {
      setMediaLoading(false);
      return;
    }
    const detailsKey = `${game.id}:${locale}`;
    const needsMedia = game.screenshots === undefined;
    const needsDetails =
      !game.description || needsMedia || lastDetailsKeyRef.current !== detailsKey;
    if (!needsDetails) {
      setMediaLoading(false);
      return;
    }
    const controller = new AbortController();
    setMediaLoading(needsMedia);
    void fetchSteamGameDetails(game.steamAppId, controller.signal)
      .then((patch) => {
        if (!controller.signal.aborted && patch) {
          lastDetailsKeyRef.current = detailsKey;
          patchCatalogGame(game.id, patch);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setMediaLoading(false);
      });
    return () => controller.abort();
  }, [game?.id, game?.steamAppId, locale, patchCatalogGame]);

  if (!game) return null;

  const chartStrokeColor = palette.chartStroke;
  const chartFillColor = palette.chartFill;
  const chartGridColor = isLight ? "rgba(15,23,42,0.08)" : "rgba(148,163,184,0.08)";
  const chartAxisColor = isLight ? "#475569" : "#64748b";
  const chartTooltipStyle = {
    backgroundColor: "hsl(var(--heroui-content1))",
    borderColor: "var(--gmcl-card-ring)",
    borderRadius: "12px",
    fontSize: "12px",
    color: "hsl(var(--heroui-foreground))",
    boxShadow: "0 8px 24px rgba(0,0,0,0.22)",
  };

  const freeDownloadUrl =
    isGameFreeToPlay(game) && releases.length === 0
      ? getFreeToPlayDownloadUrl(game)
      : null;

  const openLocationModal = () => {
    setInstallPathInput(game.installPath ?? "");
    setExePathInput(game.exePath ?? "");
    setLocationModalOpen(true);
  };

  const handleSaveLocation = () => {
    if (!installPathInput.trim() && !exePathInput.trim()) return;
    setGameLocation(game, {
      installPath: installPathInput,
      exePath: exePathInput,
    });
    setLocationModalOpen(false);
  };

  return (
    <div className="space-y-5 pb-8">
      {/* Bannière Immersif Maîtrisé */}
      <section className="surface-card relative overflow-hidden min-h-[260px] flex items-end">
        {resolveGameHeroUrl(game) && (
          <img
            src={resolveGameHeroUrl(game)}
            alt={game.title}
            className="absolute inset-0 w-full h-full object-cover object-[center_25%] opacity-70"
          />
        )}
        <div className="hero-vignette absolute inset-0" />

        <div className="relative z-10 w-full p-6 flex flex-col sm:flex-row items-start sm:items-end justify-between gap-5">
          <div className="flex items-end gap-4">
            {game.coverUrl && (
              <img
                src={game.coverUrl}
                alt={game.title}
                className="hidden sm:block w-28 aspect-[2/3] rounded-xl object-cover shadow-xl border border-white/10 shrink-0"
              />
            )}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {game.genres.map((genre) => (
                  <StatusBadge
                    key={genre}
                    surface="cover"
                    styleOverride="glass"
                    tone="default"
                  >
                    {genre}
                  </StatusBadge>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {game.logoUrl && !logoError ? (
                  <img
                    src={game.logoUrl}
                    alt={game.title}
                    onError={() => setLogoError(true)}
                    className="max-h-14 max-w-[280px] object-contain drop-shadow-[0_2px_10px_rgba(0,0,0,0.55)]"
                  />
                ) : (
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
                    {game.title}
                  </h1>
                )}
                <SourceBadge game={game} size="sm" surface="cover" />
              </div>
              <p className="text-xs text-default-500">
                {game.developer} · {game.releaseYear} · AppID{" "}
                <span className="font-mono">{game.steamAppId || "Local"}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {game.installed ? (
              runningGameId === game.id ? (
                <Button
                  color="danger"
                  variant="flat"
                  className="font-semibold px-5"
                  onPress={() => stopGame()}
                >
                  {t("common.stop")}
                </Button>
              ) : (
                <Button
                  color="primary"
                  className="font-semibold px-5"
                  startContent={
                    <Play weight="fill" size="1.15em" className="text-primary-foreground" />
                  }
                  onPress={() => launchGame(game.id)}
                >
                  {t("common.play")}
                </Button>
              )
            ) : freeDownloadUrl ? (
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
                onPress={() => openExternalUrl(freeDownloadUrl)}
              >
                {t("releases.downloadOnStore", { store: getFreeToPlayStoreLabel(game) })}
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
                onPress={() => openReleasesModal(game.id)}
              >
                {t("game.downloadCount", { count: releases.length })}
              </Button>
            )}

            <Button
              variant="flat"
              className="bg-content2/80 backdrop-blur-md font-medium"
              startContent={
                <FolderOpen weight="fill" size="1.1em" className={accentIconClass} />
              }
              onPress={openLocationModal}
            >
              {t("game.locationBtn")}
            </Button>

            <Button
              variant="flat"
              className="bg-content2/80 backdrop-blur-md font-medium"
              startContent={
                <Images weight="fill" size="1.1em" className={accentIconClass} />
              }
              onPress={() => setArtworkModalOpen(true)}
            >
              {t("artwork.customizeBtn")}
            </Button>

            {!freeDownloadUrl && (
              <Button
                variant="flat"
                className="bg-content2/80 backdrop-blur-md"
                onPress={() => openReleasesModal(game.id)}
              >
                {t("game.releasesBtn")}
              </Button>
            )}

            <Button
              isIconOnly
              variant="flat"
              aria-label={t("card.favorite")}
              className="bg-content2/80 backdrop-blur-md"
              onPress={() => toggleFavorite(game.id)}
            >
              <Star
                weight="fill"
                size="1.15em"
                className={game.favorite ? "text-warning" : accentIconClass}
              />
            </Button>

            {game.installed && (
              <Button
                isIconOnly
                variant="flat"
                aria-label={t("game.uninstall")}
                title={t("game.uninstall")}
                className="bg-content2/80 backdrop-blur-md hover:bg-danger/15 hover:text-danger transition-colors"
                onPress={() => {
                  setDeleteFiles(false);
                  setUninstallError(null);
                  setUninstallModalOpen(true);
                }}
              >
                <Trash weight="fill" size="1.1em" />
              </Button>
            )}
          </div>
        </div>
      </section>

      {/* Métriques clés */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            label: t("game.kpi.playtime"),
            value: formatPlaytime(game.playtimeMinutes, locale),
            icon: Clock,
          },
          {
            label: t("game.kpi.lastSession"),
            value: formatRelativeDate(game.lastPlayed, locale),
            icon: Play,
          },
          {
            label: t("game.kpi.diskSpace"),
            value: game.diskSizeBytes
              ? formatBytes(game.diskSizeBytes, locale)
              : t("library.notInstalled"),
            icon: HardDrive,
          },
          {
            label: t("game.kpi.availableSources"),
            value: releasesLoading
              ? t("game.kpi.indexing")
              : `${releases.length} ${releases.length > 1 ? t("common.releases") : t("common.release")}`,
            icon: Lightning,
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card key={kpi.label} shadow="none" className="surface-card">
              <CardBody className="p-3.5 flex flex-row items-center justify-between">
                <div>
                  <div className="text-[11px] text-default-500">{kpi.label}</div>
                  <div className="text-sm font-semibold font-mono tabular-nums mt-0.5">
                    {kpi.value}
                  </div>
                </div>
                <Icon weight="fill" size="1.3em" className={accentIconClass} />
              </CardBody>
            </Card>
          );
        })}
      </div>

      {/* Onglets */}
      <Tabs
        size="sm"
        selectedKey={activeTab}
        onSelectionChange={(k) => setActiveTab(String(k))}
        classNames={{
          tabList: "bg-content2/90 p-1 rounded-xl",
          cursor: "!bg-primary shadow-none",
          tabContent: "group-data-[selected=true]:!text-primary-foreground font-medium",
        }}
      >
        <Tab key="overview" title={t("game.tab.overview")}>
          <div className="space-y-4 pt-2">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <Card
                shadow="none"
                className={`surface-card ${game.installed ? "lg:col-span-5" : "lg:col-span-12"}`}
              >
                <CardBody className="p-4 space-y-2.5">
                  <h2 className="text-sm font-semibold">{t("game.about")}</h2>
                  <p className="text-xs leading-relaxed text-default-500">
                    {game.description}
                  </p>
                </CardBody>
              </Card>

              {game.installed && (
                <Card shadow="none" className="surface-card lg:col-span-7">
                  <CardBody className="p-4 space-y-3">
                    <h2 className="text-sm font-semibold">{t("game.sessionsWeek")}</h2>
                    <div className="h-[160px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart
                          data={game.weeklyActivity}
                          margin={{ top: 6, right: 8, left: -24, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient id="gameActGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor={chartFillColor} stopOpacity={0.38} />
                              <stop offset="95%" stopColor={palette.chartFillEnd} stopOpacity={0.03} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} vertical={false} />
                          <XAxis dataKey="day" stroke={chartAxisColor} fontSize={11} tickLine={false} axisLine={false} />
                          <YAxis stroke={chartAxisColor} fontSize={11} tickLine={false} axisLine={false} />
                          <Tooltip contentStyle={chartTooltipStyle} />
                          <Area
                            type="monotone"
                            dataKey="minutes"
                            stroke={chartStrokeColor}
                            strokeWidth={2}
                            fill="url(#gameActGrad)"
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </CardBody>
                </Card>
              )}
            </div>

            <GameMediaGallery
              title={game.title}
              screenshots={game.screenshots}
              movies={game.movies}
              loading={mediaLoading}
            />
          </div>
        </Tab>

        <Tab key="releases" title={t("game.tab.releases", { count: releases.length })}>
          <Card shadow="none" className="surface-card mt-2">
            <CardBody className="p-4 space-y-2">
              {releasesLoading ? (
                <div className="surface-subcard rounded-xl p-6 flex items-center justify-center gap-2 text-xs text-default-500">
                  <Spinner size="sm" color="primary" />
                  <span>{t("game.searchingReleases")}</span>
                </div>
              ) : releases.length === 0 ? (
                <div className="surface-subcard rounded-xl p-6 text-center space-y-2.5">
                  <div className="text-xs text-default-500">
                    {hasSyncedSources
                      ? t("game.noReleasesActive")
                      : t("game.noSyncedSources")}
                  </div>
                  <Button
                    size="sm"
                    variant="flat"
                    color="primary"
                    startContent={<LinkSimple weight="fill" size="1em" />}
                    onPress={() => navigate("sources")}
                  >
                    {t("game.openSources")}
                  </Button>
                </div>
              ) : (
                releases.map((rel) => {
                  const srcColor = getSourceColor(rel.sourceName);
                  return (
                  <div
                    key={rel.id}
                    className="surface-subcard rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="text-sm font-semibold truncate">{rel.title}</div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-default-500 font-mono tabular-nums">
                        <span
                          className={`inline-flex items-center gap-1 font-sans text-[11px] font-medium leading-none ${srcColor.text}`}
                        >
                          <LinkSimple weight="fill" size="0.95em" />
                          {rel.sourceName}
                        </span>
                        <span>·</span>
                        <span>{rel.fileSizeLabel}</span>
                        <span>·</span>
                        <span>{rel.protocol.toUpperCase()}</span>
                        {rel.version && (
                          <StatusBadge size="sm" tone="default" mono>
                            {rel.version}
                          </StatusBadge>
                        )}
                        {rel.hosters?.slice(0, 3).map((h) => (
                          <StatusBadge key={h} size="sm" tone="default">
                            {h}
                          </StatusBadge>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant="flat"
                        onPress={() => openReleasesModal(game.id)}
                      >
                        {t("game.mirrors")}
                      </Button>
                      <Button
                        size="sm"
                        color="primary"
                        startContent={
                          <DownloadSimple
                            weight="fill"
                            size="1.1em"
                            className="text-primary-foreground"
                          />
                        }
                        onPress={() => {
                          startDownload(game, rel);
                          navigate("downloads");
                        }}
                      >
                        {t("common.download")}
                      </Button>
                    </div>
                  </div>
                  );
                })
              )}
            </CardBody>
          </Card>
        </Tab>

        <Tab key="files" title={t("game.tab.files")}>
          <div className="space-y-4 pt-2">
            <Card shadow="none" className="surface-card">
              <CardBody className="p-4 space-y-3 text-xs">
                <div className="surface-subcard rounded-xl p-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-default-500 mb-0.5">{t("game.installDir")}</div>
                    <div className="font-mono text-foreground truncate">
                      {game.installPath ?? t("library.notInstalled")}
                    </div>
                  </div>
                  <FolderOpen weight="fill" size="1.3em" className={accentIconClass} />
                </div>
                <div className="surface-subcard rounded-xl p-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-default-500 mb-0.5">{t("game.mainExe")}</div>
                    <div className="font-mono text-foreground truncate">
                      {game.exePath ?? t("game.notConfigured")}
                    </div>
                  </div>
                </div>
                {game.installed && (
                  <div className="surface-subcard rounded-xl p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-foreground font-medium">
                        {t("game.uninstall")}
                      </div>
                      <div className="text-default-500 text-[11px]">
                        {t("game.uninstallDesc")}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="flat"
                      color="danger"
                      className="shrink-0 font-medium"
                      startContent={<Trash weight="fill" size="1em" />}
                      onPress={() => {
                        setDeleteFiles(false);
                        setUninstallError(null);
                        setUninstallModalOpen(true);
                      }}
                    >
                      {t("game.uninstall")}
                    </Button>
                  </div>
                )}
              </CardBody>
            </Card>

            {game.installed && (
              <GameSavesCard game={game} accentIconClass={accentIconClass} />
            )}
          </div>
        </Tab>
      </Tabs>

      <Modal
        isOpen={locationModalOpen}
        onOpenChange={setLocationModalOpen}
        size="md"
        placement="center"
        backdrop="blur"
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
              <ModalHeader className="flex items-center gap-2 text-base font-semibold">
                <FolderOpen weight="fill" size="1.15em" className={accentIconClass} />
                {t("game.locationModalTitle", { title: game.title })}
              </ModalHeader>
              <ModalBody className="py-4 space-y-3">
                <input
                  ref={exePickerRef}
                  type="file"
                  accept=".exe,.lnk,.bat,.cmd"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const pickedPath =
                      (file as File & { path?: string }).path || file.name;
                    setExePathInput(pickedPath);
                    if (!installPathInput.trim() && pickedPath.includes("\\")) {
                      setInstallPathInput(pickedPath.replace(/\\[^\\]+$/, ""));
                    }
                  }}
                />
                <div className="flex items-end gap-2">
                  <Input
                    size="sm"
                    label={t("game.installDir")}
                    placeholder={
                      game.source === "riot"
                        ? `C:\\Riot Games\\${game.title}`
                        : game.source === "epic"
                        ? `C:\\Program Files\\Epic Games\\${game.title}`
                        : `C:\\Program Files (x86)\\Steam\\steamapps\\common\\${game.title}`
                    }
                    value={installPathInput}
                    onValueChange={setInstallPathInput}
                    className="flex-1"
                  />
                  {isTauri() && (
                    <Button
                      size="sm"
                      variant="flat"
                      className="h-12 shrink-0"
                      startContent={<FolderOpen weight="fill" size="1em" />}
                      onPress={() => {
                        void pickDirectory(installPathInput || undefined).then((dir) => {
                          if (dir) setInstallPathInput(dir);
                        });
                      }}
                    >
                      {t("game.browse")}
                    </Button>
                  )}
                </div>
                <div className="flex items-end gap-2">
                  <Input
                    size="sm"
                    label={t("game.exeLabel")}
                    placeholder={
                      game.source === "riot"
                        ? `C:\\Riot Games\\${game.title}\\game.exe`
                        : `D:\\Games\\${game.title}\\game.exe`
                    }
                    value={exePathInput}
                    onValueChange={setExePathInput}
                    className="flex-1"
                  />
                  <Button
                    size="sm"
                    variant="flat"
                    className="h-12 shrink-0"
                    startContent={<FolderOpen weight="fill" size="1em" />}
                    onPress={() => {
                      if (isTauri()) {
                        void pickExecutableFile(installPathInput || undefined).then(
                          (pickedPath) => {
                            if (!pickedPath) return;
                            setExePathInput(pickedPath);
                            if (!installPathInput.trim() && /[\\/]/.test(pickedPath)) {
                              setInstallPathInput(pickedPath.replace(/[\\/][^\\/]+$/, ""));
                            }
                          }
                        );
                      } else {
                        exePickerRef.current?.click();
                      }
                    }}
                  >
                    {t("game.browse")}
                  </Button>
                </div>
                <p className="text-[11px] text-default-500">
                  {t("game.locationHint")}
                </p>
              </ModalBody>
              <ModalFooter>
                <Button size="sm" variant="flat" onPress={onClose}>
                  {t("common.cancel")}
                </Button>
                <Button
                  size="sm"
                  color="primary"
                  isDisabled={!installPathInput.trim() && !exePathInput.trim()}
                  onPress={handleSaveLocation}
                >
                  {t("common.save")}
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>

      <Modal
        isOpen={uninstallModalOpen}
        onOpenChange={(open) => {
          if (!uninstalling) setUninstallModalOpen(open);
        }}
        placement="center"
        backdrop="blur"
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
              <ModalHeader className="text-base font-semibold flex items-center gap-2">
                <Trash weight="fill" size="1.15em" className="text-danger" />
                <span>{t("game.uninstallTitle", { title: game.title })}</span>
              </ModalHeader>
              <ModalBody className="py-4 space-y-3 text-xs">
                <p className="text-default-500">{t("game.uninstallDesc")}</p>

                {game.installPath && (
                  <div className="surface-subcard rounded-xl p-2.5 font-mono text-[11px] text-default-400 truncate">
                    {game.installPath}
                  </div>
                )}

                {game.installPath && (
                  <div className="space-y-1.5">
                    <Checkbox
                      size="sm"
                      color="danger"
                      isSelected={deleteFiles}
                      onValueChange={setDeleteFiles}
                    >
                      <span className="text-xs font-medium text-foreground">
                        {t("game.uninstallDeleteFiles")}
                      </span>
                    </Checkbox>
                    {deleteFiles && (
                      <p className="text-[11px] text-danger pl-6">
                        {t("game.uninstallDeleteWarn", {
                          size: formatBytes(game.diskSizeBytes ?? 0, locale),
                        })}
                      </p>
                    )}
                  </div>
                )}

                {uninstallError && (
                  <div className="rounded-xl bg-danger/10 border border-danger/25 px-3 py-2 text-[11px] text-danger">
                    {uninstallError}
                  </div>
                )}
              </ModalBody>
              <ModalFooter>
                <Button
                  size="sm"
                  variant="flat"
                  isDisabled={uninstalling}
                  onPress={onClose}
                >
                  {t("common.cancel")}
                </Button>
                <Button
                  size="sm"
                  color="danger"
                  isLoading={uninstalling}
                  startContent={
                    !uninstalling ? <Trash weight="fill" size="1em" /> : undefined
                  }
                  onPress={async () => {
                    setUninstalling(true);
                    setUninstallError(null);
                    try {
                      await removeGame(game.id, { deleteFiles });
                      setUninstallModalOpen(false);
                      navigate("library");
                    } catch (err) {
                      setUninstallError(
                        err instanceof Error
                          ? err.message
                          : t("game.uninstallError")
                      );
                    } finally {
                      setUninstalling(false);
                    }
                  }}
                >
                  {deleteFiles
                    ? t("game.uninstallConfirm")
                    : t("game.uninstallRemoveOnly")}
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>

      <ArtworkPickerModal
        game={game}
        isOpen={artworkModalOpen}
        onClose={() => setArtworkModalOpen(false)}
      />
    </div>
  );
}
