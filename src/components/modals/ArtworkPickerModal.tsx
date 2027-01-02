import { useCallback, useEffect, useState } from "react";
import {
  Button,
  Chip,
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
import { Check, Gear, Images, MagnifyingGlass } from "@phosphor-icons/react";
import type { Game } from "@/types/gmcl";
import { useAppStore } from "@/stores/useAppStore";
import { useUiStore } from "@/stores/useUiStore";
import { useTranslation } from "@/lib/i18n";
import { cleanTitleForSgdb } from "@/services/sgdbApi";
import {
  sgdbGetArtwork,
  sgdbGetGameBySteamId,
  sgdbGetStatus,
  sgdbSearchGames,
  type SgdbAsset,
  type SgdbAssetKind,
  type SgdbGame,
  type SgdbStatus,
} from "@/services/tauriBridge";

interface ArtworkPickerModalProps {
  game: Game;
  isOpen: boolean;
  onClose: () => void;
}

export function ArtworkPickerModal({
  game,
  isOpen,
  onClose,
}: ArtworkPickerModalProps) {
  const { t } = useTranslation();
  const { settings, updateGameArtwork } = useAppStore();
  const { navigate } = useUiStore();

  const [status, setStatus] = useState<SgdbStatus | null>(null);
  const [query, setQuery] = useState("");
  const [gamesList, setGamesList] = useState<SgdbGame[]>([]);
  const [selectedSgdbGame, setSelectedSgdbGame] = useState<SgdbGame | null>(null);
  const [activeKind, setActiveKind] = useState<SgdbAssetKind>("grids");
  const [assets, setAssets] = useState<SgdbAsset[]>([]);
  const [searchingGames, setSearchingGames] = useState(false);
  const [loadingAssets, setLoadingAssets] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const proxyUrl = settings.sgdbProxyUrl;
  const animated = Boolean(settings.sgdbPreferAnimated);

  const runSearch = useCallback(
    async (term: string, fallbackSteamAppId?: number) => {
      setSearchingGames(true);
      setError(null);
      try {
        let initialMatch: SgdbGame | null = null;
        if (fallbackSteamAppId && fallbackSteamAppId > 0) {
          initialMatch = await sgdbGetGameBySteamId(
            fallbackSteamAppId,
            proxyUrl
          ).catch(() => null);
        }
        const cleaned = cleanTitleForSgdb(term) || term.trim();
        const results = cleaned
          ? await sgdbSearchGames(cleaned, proxyUrl)
          : [];
        const merged = initialMatch
          ? [initialMatch, ...results.filter((g) => g.id !== initialMatch!.id)]
          : results;
        setGamesList(merged);
        if (merged.length > 0) {
          const existingById = game.sgdbGameId
            ? merged.find((g) => g.id === game.sgdbGameId)
            : undefined;
          setSelectedSgdbGame(existingById ?? merged[0]);
        } else {
          setSelectedSgdbGame(null);
          setAssets([]);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        setGamesList([]);
        setSelectedSgdbGame(null);
      } finally {
        setSearchingGames(false);
      }
    },
    [game.sgdbGameId, proxyUrl]
  );

  useEffect(() => {
    if (!isOpen) return;
    setQuery(game.title);
    setActiveKind("grids");
    setError(null);
    let active = true;

    void sgdbGetStatus(proxyUrl).then((st) => {
      if (!active) return;
      setStatus(st);
      if (st.mode !== "unconfigured") {
        void runSearch(game.title, game.steamAppId);
      }
    });

    return () => {
      active = false;
    };
  }, [isOpen, game.id, game.title, game.steamAppId, proxyUrl, runSearch]);

  useEffect(() => {
    if (!isOpen || !selectedSgdbGame) return;
    let active = true;
    setLoadingAssets(true);
    setError(null);
    void sgdbGetArtwork(selectedSgdbGame.id, activeKind, {
      animated,
      proxyUrl,
    })
      .then((list) => {
        if (active) setAssets(list);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : String(err));
          setAssets([]);
        }
      })
      .finally(() => {
        if (active) setLoadingAssets(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, selectedSgdbGame, activeKind, animated, proxyUrl]);

  const currentUrlForKind = (kind: SgdbAssetKind): string | undefined => {
    switch (kind) {
      case "grids":
        return game.coverUrl;
      case "heroes":
        return game.heroUrl;
      case "logos":
        return game.logoUrl;
      case "icons":
        return game.iconUrl;
    }
  };

  const applyAsset = (url: string) => {
    const patch =
      activeKind === "grids"
        ? { coverUrl: url }
        : activeKind === "heroes"
          ? { heroUrl: url }
          : activeKind === "logos"
            ? { logoUrl: url }
            : { iconUrl: url };
    updateGameArtwork(game.id, {
      ...patch,
      sgdbGameId: selectedSgdbGame?.id ?? game.sgdbGameId,
    });
  };

  const activeUrl = currentUrlForKind(activeKind);

  const gridColsClass =
    activeKind === "grids"
      ? "grid-cols-2 sm:grid-cols-4 md:grid-cols-5"
      : activeKind === "heroes"
        ? "grid-cols-1 sm:grid-cols-2"
        : activeKind === "logos"
          ? "grid-cols-2 sm:grid-cols-3"
          : "grid-cols-3 sm:grid-cols-5 md:grid-cols-6";

  const aspectClass =
    activeKind === "grids"
      ? "aspect-[2/3]"
      : activeKind === "heroes"
        ? "aspect-[1920/620]"
        : activeKind === "logos"
          ? "aspect-[16/9]"
          : "aspect-square";

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="4xl"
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
        <ModalHeader className="flex items-center gap-2 text-base font-semibold">
          <Images weight="fill" size="1.2em" className="accent-icon" />
          <span>
            {t("artwork.modalTitle")} — {game.title}
          </span>
        </ModalHeader>

        <ModalBody className="py-4 space-y-4">
          {status?.mode === "unconfigured" ? (
            <div className="surface-subcard rounded-xl p-6 text-center space-y-3">
              <Images
                weight="duotone"
                size="2.5em"
                className="mx-auto text-default-400"
              />
              <div className="text-sm font-semibold">
                {t("artwork.unconfiguredTitle")}
              </div>
              <p className="text-xs text-default-500 max-w-md mx-auto">
                {t("artwork.unconfiguredDesc")}
              </p>
              <Button
                size="sm"
                color="primary"
                startContent={<Gear weight="fill" size="1.05em" />}
                onPress={() => {
                  onClose();
                  navigate("settings");
                }}
              >
                {t("artwork.openSettings")}
              </Button>
            </div>
          ) : (
            <>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void runSearch(query);
                }}
              >
                <Input
                  size="sm"
                  variant="flat"
                  value={query}
                  onValueChange={setQuery}
                  placeholder={t("artwork.searchPlaceholder")}
                  startContent={
                    <MagnifyingGlass size="1.05em" className="text-default-400" />
                  }
                />
                <Button
                  size="sm"
                  color="primary"
                  type="submit"
                  isLoading={searchingGames}
                  className="shrink-0"
                >
                  {t("artwork.searchBtn")}
                </Button>
              </form>

              {gamesList.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {gamesList.slice(0, 8).map((item) => {
                    const isSelected = selectedSgdbGame?.id === item.id;
                    return (
                      <Chip
                        key={item.id}
                        size="sm"
                        variant={isSelected ? "solid" : "flat"}
                        color={isSelected ? "primary" : "default"}
                        className="cursor-pointer"
                        onClick={() => setSelectedSgdbGame(item)}
                      >
                        {item.name}
                      </Chip>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <Tabs
                  size="sm"
                  selectedKey={activeKind}
                  onSelectionChange={(k) => setActiveKind(k as SgdbAssetKind)}
                  classNames={{
                    tabList: "bg-content2/90 p-1 rounded-xl",
                    cursor: "!bg-primary shadow-none",
                    tabContent:
                      "group-data-[selected=true]:!text-primary-foreground font-medium",
                  }}
                >
                  <Tab key="grids" title={t("artwork.tab.grids")} />
                  <Tab key="heroes" title={t("artwork.tab.heroes")} />
                  <Tab key="logos" title={t("artwork.tab.logos")} />
                  <Tab key="icons" title={t("artwork.tab.icons")} />
                </Tabs>

                {activeKind === "logos" && game.logoUrl && (
                  <Button
                    size="sm"
                    variant="flat"
                    color="danger"
                    onPress={() => applyAsset("")}
                  >
                    {t("artwork.clearAsset", { kind: t("artwork.tab.logos") })}
                  </Button>
                )}
              </div>

              {error && (
                <div className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs text-danger">
                  {error}
                </div>
              )}

              {searchingGames || loadingAssets ? (
                <div className="py-12 flex justify-center">
                  <Spinner size="md" />
                </div>
              ) : !selectedSgdbGame ? (
                <div className="py-10 text-center text-xs text-default-500">
                  {t("artwork.noGameMatch")}
                </div>
              ) : assets.length === 0 ? (
                <div className="py-10 text-center text-xs text-default-500">
                  {t("artwork.noResults")}
                </div>
              ) : (
                <div className={`grid ${gridColsClass} gap-3`}>
                  {assets.slice(0, 30).map((asset) => {
                    const isApplied = activeUrl === asset.url;
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => applyAsset(asset.url)}
                        className={`group relative overflow-hidden rounded-xl border transition-all text-left surface-subcard ${
                          isApplied
                            ? "!border-primary ring-2 ring-primary/40"
                            : "!border-divider hover:!border-primary/60"
                        } ${
                          activeKind === "logos" || activeKind === "icons"
                            ? "p-2"
                            : ""
                        }`}
                      >
                        <div className={`w-full ${aspectClass} relative flex items-center justify-center overflow-hidden`}>
                          <img
                            src={asset.thumb || asset.url}
                            alt={selectedSgdbGame.name}
                            loading="lazy"
                            className={`w-full h-full ${
                              activeKind === "logos" || activeKind === "icons"
                                ? "object-contain"
                                : "object-cover"
                            } group-hover:scale-[1.03] transition-transform`}
                          />
                          {isApplied && (
                            <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold text-primary-foreground shadow">
                              <Check weight="bold" size="1em" />
                              {t("artwork.applied")}
                            </span>
                          )}
                        </div>
                        <div className="px-2 py-1 flex items-center justify-between text-[10px] text-default-500 font-mono">
                          <span>
                            {asset.width}×{asset.height}
                          </span>
                          {asset.isAnimated && (
                            <span className="text-primary font-semibold">ANIM</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </ModalBody>

        <ModalFooter>
          <Button size="sm" variant="flat" onPress={onClose}>
            {t("common.close")}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
