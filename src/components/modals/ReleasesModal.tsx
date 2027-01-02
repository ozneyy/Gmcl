import { useMemo, useState } from "react";
import {
  Button,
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
import {
  ArrowSquareOut,
  DownloadSimple,
  Globe,
  Lightning,
  LinkSimple,
  Magnet,
  MagnifyingGlass,
} from "@phosphor-icons/react";
import {
  getFreeToPlayDownloadUrl,
  getFreeToPlayStoreLabel,
  isGameFreeToPlay,
  openExternalUrl,
} from "@/lib/freeToPlay";
import { useUiStore } from "@/stores/useUiStore";
import { useAppStore } from "@/stores/useAppStore";
import { useGameReleases } from "@/hooks/useGameReleases";
import { detectHosterLabel, detectUriProtocol, sortPreferredUris } from "@/services/hydraParser";
import { getSourceColor } from "@/lib/sourceColor";
import { useTranslation } from "@/lib/i18n";
import type { GameRelease, ReleaseProtocol } from "@/types/gmcl";

interface MirrorOption {
  uri: string;
  protocol: ReleaseProtocol;
  label: string;
}

function getReleaseMirrors(rel: GameRelease, hasActiveDebrid: boolean): MirrorOption[] {
  const rawUris = sortPreferredUris(
    rel.uris && rel.uris.length > 0 ? rel.uris : [rel.uri]
  );
  const options: MirrorOption[] = [];

  for (const uri of rawUris) {
    const baseProto = detectUriProtocol(uri);
    const hoster = detectHosterLabel(uri);
    if (baseProto === "torrent" && hasActiveDebrid) {
      options.push({ uri, protocol: "debrid", label: "Debrid (Cache)" });
    }
    options.push({
      uri,
      protocol: baseProto,
      label: baseProto === "torrent" ? "Torrent (P2P)" : `DDL · ${hoster}`,
    });
  }

  return options;
}

export function ReleasesModal() {
  const { releasesModalGameId, openReleasesModal, navigate } = useUiStore();
  const { games, catalogCache, startDownload, debridAccounts } = useAppStore();
  const { t, locale } = useTranslation();

  const [filter, setFilter] = useState<"all" | ReleaseProtocol>("all");
  const [query, setQuery] = useState("");
  const [selectedMirrorByRel, setSelectedMirrorByRel] = useState<Record<string, number>>({});

  const accentIconClass = "accent-icon";
  const game =
    games.find((g) => g.id === releasesModalGameId) ??
    (releasesModalGameId ? catalogCache[releasesModalGameId] : null) ??
    null;
  const activeDebrid = debridAccounts.find((d) => d.enabled && d.status === "connected");
  const { releases, loading, hasSyncedSources } = useGameReleases(game);

  const protocolCounts = useMemo(() => {
    const counts: Record<ReleaseProtocol, number> = {
      debrid: 0,
      torrent: 0,
      ddl: 0,
    };
    const hasDebrid = Boolean(activeDebrid);
    for (const r of releases) {
      const mirrors = getReleaseMirrors(r, hasDebrid);
      if (r.protocol === "debrid" || mirrors.some((m) => m.protocol === "debrid")) {
        counts.debrid++;
      }
      if (r.protocol === "torrent" || mirrors.some((m) => m.protocol === "torrent")) {
        counts.torrent++;
      }
      if (r.protocol === "ddl" || mirrors.some((m) => m.protocol === "ddl")) {
        counts.ddl++;
      }
    }
    return counts;
  }, [releases, activeDebrid]);

  const filteredReleases = useMemo(() => {
    return releases.filter((r) => {
      if (filter !== "all") {
        const mirrors = getReleaseMirrors(r, Boolean(activeDebrid));
        const supportsFilter =
          r.protocol === filter || mirrors.some((m) => m.protocol === filter);
        if (!supportsFilter) return false;
      }
      if (
        query.trim() &&
        !`${r.title} ${r.sourceName} ${r.version ?? ""} ${r.hosters?.join(" ") ?? ""}`
          .toLowerCase()
          .includes(query.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [releases, filter, query, activeDebrid]);

  return (
    <Modal
      isOpen={Boolean(game)}
      onOpenChange={(open) => !open && openReleasesModal(null)}
      placement="center"
      backdrop="blur"
      scrollBehavior="inside"
      size="2xl"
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
            <ModalHeader className="flex flex-col gap-1">
              <div className="flex items-center justify-between pr-6">
                <span className="text-base font-semibold">
                  {t("releases.title", { title: game?.title ?? "" })}
                </span>
                {activeDebrid && (
                  <StatusBadge
                    size="sm"
                    tone="success"
                    icon={<Lightning weight="fill" size="0.95em" />}
                  >
                    {t("releases.priority", { name: activeDebrid.name })}
                  </StatusBadge>
                )}
              </div>
              <p className="text-xs font-normal text-default-500">
                {t("releases.subtitle")}
              </p>
            </ModalHeader>

            <ModalBody className="py-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <Tabs
                  size="sm"
                  selectedKey={filter}
                  onSelectionChange={(k) => setFilter(k as "all" | ReleaseProtocol)}
                  classNames={{
                    tabList: "bg-content2/90 p-1 rounded-xl",
                    cursor: "!bg-primary shadow-none",
                    tabContent:
                      "group-data-[selected=true]:!text-primary-foreground font-medium",
                  }}
                >
                  <Tab key="all" title={t("releases.tab.all", { count: releases.length })} />
                  <Tab key="debrid" title={`Debrid (${protocolCounts.debrid})`} />
                  <Tab key="torrent" title={`Torrent (${protocolCounts.torrent})`} />
                  <Tab key="ddl" title={`DDL (${protocolCounts.ddl})`} />
                </Tabs>

                <Input
                  size="sm"
                  variant="flat"
                  value={query}
                  onValueChange={setQuery}
                  placeholder={t("releases.filterPlaceholder")}
                  className="sm:max-w-[250px]"
                  startContent={
                    <MagnifyingGlass
                      weight="fill"
                      size="1.1em"
                      className={accentIconClass}
                    />
                  }
                />
              </div>

              {loading ? (
                <div className="surface-subcard rounded-xl p-8 flex items-center justify-center gap-2 text-xs text-default-500">
                  <Spinner size="sm" color="primary" />
                  <span>{t("releases.searching")}</span>
                </div>
              ) : filteredReleases.length === 0 ? (
                (() => {
                  const freeUrl =
                    game && isGameFreeToPlay(game)
                      ? getFreeToPlayDownloadUrl(game)
                      : null;
                  const freeStoreLabel = game
                    ? getFreeToPlayStoreLabel(game)
                    : t("releases.storeFallback");
                  return (
                    <div className="surface-subcard rounded-xl p-6 text-center space-y-2.5">
                      <div className="text-xs text-default-500">
                        {freeUrl
                          ? t("releases.freeNote", { store: freeStoreLabel })
                          : !hasSyncedSources
                          ? t("releases.noSyncedSources")
                          : t("releases.noMatching")}
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {freeUrl && (
                          <Button
                            size="sm"
                            color="primary"
                            startContent={<ArrowSquareOut weight="bold" size="1em" />}
                            onPress={() => openExternalUrl(freeUrl)}
                          >
                            {t("releases.downloadOnStore", { store: freeStoreLabel })}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="flat"
                          color="primary"
                          startContent={<LinkSimple weight="fill" size="1em" />}
                          onPress={() => {
                            onClose();
                            navigate("sources");
                          }}
                        >
                          {t("releases.manageSources")}
                        </Button>
                      </div>
                    </div>
                  );
                })()
              ) : (
                <div className="space-y-2">
                  {filteredReleases.map((rel) => {
                    const mirrors = getReleaseMirrors(rel, Boolean(activeDebrid));
                    const filteredMirrors =
                      filter === "all"
                        ? mirrors
                        : mirrors.filter((m) => m.protocol === filter);
                    const activeList =
                      filteredMirrors.length > 0 ? filteredMirrors : mirrors;
                    const selectedIdx = Math.min(
                      selectedMirrorByRel[rel.id] ?? 0,
                      Math.max(0, activeList.length - 1)
                    );
                    const chosen = activeList[selectedIdx] ?? {
                      uri: rel.uri,
                      protocol: rel.protocol,
                      label: rel.protocol.toUpperCase(),
                    };

                    const uploadDateValid = new Date(rel.uploadDate).getTime() > 0;
                    const srcColor = getSourceColor(rel.sourceName);

                    return (
                      <div
                        key={rel.id}
                        className="surface-subcard rounded-xl p-3 space-y-2.5"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="text-sm font-semibold text-foreground truncate">
                              {rel.title}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-default-500">
                              <span
                                className={`inline-flex items-center gap-1 text-[11px] font-medium leading-none ${srcColor.text}`}
                              >
                                <LinkSimple weight="fill" size="0.95em" />
                                {rel.sourceName}
                              </span>
                              <span>·</span>
                              <span className="font-mono tabular-nums">
                                {rel.fileSizeLabel}
                              </span>
                              {uploadDateValid && (
                                <>
                                  <span>·</span>
                                  <span className="font-mono tabular-nums">
                                    {new Date(rel.uploadDate).toLocaleDateString(
                                      locale === "fr" ? "fr-FR" : "en-US"
                                    )}
                                  </span>
                                </>
                              )}
                              {rel.version && (
                                <StatusBadge tone="default" mono>
                                  {rel.version}
                                </StatusBadge>
                              )}
                              {rel.languages && (
                                <StatusBadge tone="default" mono>
                                  {rel.languages}
                                </StatusBadge>
                              )}
                              {rel.archiveType && (
                                <StatusBadge tone="default" mono>
                                  .{rel.archiveType}
                                </StatusBadge>
                              )}
                              {chosen.protocol === "debrid" ? (
                                <StatusBadge
                                  tone="primary"
                                  icon={<Lightning weight="fill" size="0.95em" />}
                                >
                                  Debrid
                                </StatusBadge>
                              ) : chosen.protocol === "torrent" ? (
                                <StatusBadge
                                  tone="default"
                                  mono
                                  icon={<Magnet weight="fill" size="0.95em" />}
                                >
                                  Torrent
                                </StatusBadge>
                              ) : (
                                <StatusBadge
                                  tone="default"
                                  icon={<Globe weight="fill" size="0.95em" />}
                                >
                                  {chosen.label}
                                </StatusBadge>
                              )}
                            </div>
                          </div>

                          <Button
                            size="sm"
                            color="primary"
                            className="shrink-0 font-medium"
                            startContent={
                              <DownloadSimple
                                weight="fill"
                                size="1.15em"
                                className="text-primary-foreground"
                              />
                            }
                            onPress={() => {
                              if (!game) return;
                              startDownload(game, rel, {
                                uri: chosen.uri,
                                protocol: chosen.protocol,
                              });
                              onClose();
                              navigate("downloads");
                            }}
                          >
                            {t("common.download")}
                          </Button>
                        </div>

                        {/* Choix du protocole / miroir (Debrid / Torrent / DDL) si plusieurs options */}
                        {activeList.length > 1 && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-divider">
                            <span className="text-[10px] uppercase tracking-wider text-default-400 mr-1">
                              {t("releases.modeMirror")}
                            </span>
                            {activeList.slice(0, 6).map((m, idx) => (
                              <button
                                key={`${rel.id}-m-${idx}`}
                                type="button"
                                onClick={() =>
                                  setSelectedMirrorByRel((prev) => ({
                                    ...prev,
                                    [rel.id]: idx,
                                  }))
                                }
                                className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors ${
                                  idx === selectedIdx
                                    ? "bg-primary text-primary-foreground"
                                    : "bg-content2/80 text-default-500 hover:text-foreground"
                                }`}
                              >
                                {m.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </ModalBody>

            <ModalFooter>
              <Button size="sm" variant="flat" onPress={onClose}>
                {t("common.close")}
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}
