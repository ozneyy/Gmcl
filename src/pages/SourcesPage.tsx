import { useMemo, useRef, useState } from "react";
import {
  Button,
  Card,
  CardBody,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Progress,
  Switch,
} from "@heroui/react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  ArrowsClockwise,
  CheckCircle,
  DownloadSimple,
  Globe,
  LinkSimple,
  Magnet,
  Plus,
  Sparkle,
  Trash,
  UploadSimple,
  WarningCircle,
} from "@phosphor-icons/react";
import { useAppStore } from "@/stores/useAppStore";
import {
  HYDRA_SOURCE_PRESETS,
  inspectSourceUrl,
} from "@/services/sourcesService";
import { formatBytes, formatRelativeDate } from "@/lib/format";
import { getSourceColor } from "@/lib/sourceColor";
import { useTranslation } from "@/lib/i18n";

export function SourcesPage() {
  const { t, locale } = useTranslation();
  const {
    sources,
    toggleSource,
    addSource,
    removeSource,
    syncSource,
    syncAllSources,
    importSources,
  } = useAppStore();

  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [inspecting, setInspecting] = useState(false);
  const [inspectInfo, setInspectInfo] = useState<string | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const accentIconClass = "accent-icon";

  const totalIndexed = useMemo(
    () =>
      sources
        .filter((s) => s.enabled)
        .reduce((acc, s) => acc + s.entriesCount, 0),
    [sources]
  );

  const anySyncing = sources.some((s) => s.status === "syncing");

  const availablePresets = useMemo(
    () =>
      HYDRA_SOURCE_PRESETS.filter(
        (preset) =>
          !sources.some(
            (s) => s.url.toLowerCase() === preset.url.toLowerCase()
          )
      ),
    [sources]
  );

  const handleInspect = async () => {
    const trimmed = url.trim();
    if (!trimmed) return;
    setInspecting(true);
    setInspectError(null);
    setInspectInfo(null);
    try {
      const info = await inspectSourceUrl(trimmed);
      if (!name.trim()) setName(info.name);
      setInspectInfo(
        t("sources.validManifest", {
          name: info.name,
          count: info.count.toLocaleString(locale === "fr" ? "fr-FR" : "en-US"),
        })
      );
    } catch (err) {
      setInspectError(
        err instanceof Error ? err.message : t("sources.readError")
      );
    } finally {
      setInspecting(false);
    }
  };

  const handleAdd = (onClose: () => void) => {
    if (!url.trim()) return;
    void addSource(name.trim() || "Source Hydra", url.trim());
    setName("");
    setUrl("");
    setInspectInfo(null);
    setInspectError(null);
    onClose();
  };

  const handleExport = () => {
    const payload = sources.map(({ name: sName, url: sUrl, enabled }) => ({
      name: sName,
      url: sUrl,
      enabled,
    }));
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objUrl;
    a.download = "gmcl-sources.json";
    a.click();
    URL.revokeObjectURL(objUrl);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        await importSources(parsed);
      }
    } catch {
      // ignore malformed file
    } finally {
      e.target.value = "";
    }
  };

  return (
    <div className="space-y-5 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t("sources.title")}</h1>
          <p className="text-xs text-default-500">
            {t("sources.subtitlePrefix")}{" "}
            <span className="font-mono tabular-nums">
              {totalIndexed.toLocaleString(locale === "fr" ? "fr-FR" : "en-US")}
            </span>{" "}
            {t("sources.subtitleSuffix")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={handleImportFile}
          />
          <Button
            size="sm"
            variant="flat"
            startContent={<UploadSimple weight="fill" size="1.05em" className={accentIconClass} />}
            onPress={() => fileInputRef.current?.click()}
          >
            {t("sources.import")}
          </Button>
          <Button
            size="sm"
            variant="flat"
            startContent={<DownloadSimple weight="fill" size="1.05em" className={accentIconClass} />}
            onPress={handleExport}
          >
            {t("sources.export")}
          </Button>
          <Button
            size="sm"
            variant="flat"
            isDisabled={anySyncing}
            startContent={
              <ArrowsClockwise
                weight="fill"
                size="1.05em"
                className={`${accentIconClass} ${anySyncing ? "animate-spin" : ""}`}
              />
            }
            onPress={() => void syncAllSources(true)}
          >
            {t("sources.syncAll")}
          </Button>
          <Button
            size="sm"
            color="primary"
            className="font-medium"
            startContent={
              <Plus weight="fill" size="1.1em" className="text-primary-foreground" />
            }
            onPress={() => setModalOpen(true)}
          >
            {t("sources.addSource")}
          </Button>
        </div>
      </div>

      {/* Sources configurées */}
      <div className="space-y-3">
        {sources.map((src) => {
          const neverSynced = new Date(src.lastSyncedAt).getTime() <= 0;
          const srcColor = getSourceColor(src.name);
          return (
            <Card
              key={src.id}
              shadow="none"
              className="surface-card"
              style={{
                borderLeftWidth: 3,
                borderLeftColor: srcColor.accentHex,
              }}
            >
              <CardBody className="p-4 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <LinkSimple
                        weight="fill"
                        size="1.15em"
                        className={`shrink-0 ${srcColor.text}`}
                      />
                      <span className="text-sm font-semibold">{src.name}</span>
                      <StatusBadge
                        tone={
                          src.status === "syncing"
                            ? "warning"
                            : src.status === "error"
                              ? "danger"
                              : neverSynced
                                ? "default"
                                : "success"
                        }
                        pulse={src.status === "syncing"}
                      >
                        {src.status === "syncing"
                          ? t("sources.status.syncing", { progress: src.syncProgress ?? 0 })
                          : src.status === "error"
                            ? t("sources.status.error")
                            : neverSynced
                              ? t("sources.status.pending")
                              : t("sources.status.valid")}
                      </StatusBadge>

                      {src.protocols?.includes("torrent") && (
                        <StatusBadge
                          size="sm"
                          tone="default"
                          icon={<Magnet weight="fill" size="0.9em" />}
                        >
                          Torrent / Debrid
                        </StatusBadge>
                      )}
                      {src.protocols?.includes("ddl") && (
                        <StatusBadge
                          size="sm"
                          tone="default"
                          icon={<Globe weight="fill" size="0.9em" />}
                        >
                          DDL
                        </StatusBadge>
                      )}
                    </div>

                    <div className="text-xs font-mono text-default-500 truncate">
                      {src.url}
                    </div>

                    <div className="text-[11px] text-default-500 font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>
                        {t("sources.entries", {
                          count: src.entriesCount.toLocaleString(locale === "fr" ? "fr-FR" : "en-US"),
                        })}
                      </span>
                      {src.byteSize ? (
                        <>
                          <span>·</span>
                          <span>{formatBytes(src.byteSize, locale)}</span>
                        </>
                      ) : null}
                      <span>·</span>
                      <span>
                        {neverSynced
                          ? t("sources.neverSynced")
                          : t("sources.synced", {
                              time: formatRelativeDate(src.lastSyncedAt, locale),
                            })}
                      </span>
                    </div>

                    {src.status === "error" && src.errorMessage && (
                      <div className="flex items-center gap-1.5 text-[11px] text-danger pt-0.5">
                        <WarningCircle weight="fill" size="1.05em" className="shrink-0" />
                        <span className="truncate">{src.errorMessage}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      isIconOnly
                      size="sm"
                      variant="flat"
                      aria-label={t("sources.syncAria")}
                      isDisabled={src.status === "syncing"}
                      onPress={() => void syncSource(src.id, true)}
                    >
                      <ArrowsClockwise
                        weight="fill"
                        size="1.1em"
                        className={`${accentIconClass} ${
                          src.status === "syncing" ? "animate-spin" : ""
                        }`}
                      />
                    </Button>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="flat"
                      color="danger"
                      aria-label={t("sources.removeAria")}
                      onPress={() => removeSource(src.id)}
                    >
                      <Trash weight="fill" size="1.1em" />
                    </Button>
                    <Switch
                      size="sm"
                      isSelected={src.enabled}
                      onValueChange={() => toggleSource(src.id)}
                      aria-label={t("sources.enableAria", { name: src.name })}
                    />
                  </div>
                </div>

                {src.status === "syncing" && (
                  <Progress
                    size="sm"
                    color="primary"
                    value={src.syncProgress ?? 10}
                    aria-label={t("sources.syncingAria", { name: src.name })}
                    className="max-w-full"
                  />
                )}
              </CardBody>
            </Card>
          );
        })}
      </div>

      {/* Presets Hydra recommandés */}
      {availablePresets.length > 0 && (
        <div className="space-y-2.5 pt-2">
          <div className="flex items-center gap-2">
            <Sparkle weight="fill" size="1.05em" className={accentIconClass} />
            <h2 className="text-sm font-semibold">{t("sources.recommendedTitle")}</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {availablePresets.map((preset) => {
              const presetColor = getSourceColor(preset.name);
              return (
              <Card
                key={preset.id}
                shadow="none"
                className="surface-card"
                style={{
                  borderLeftWidth: 3,
                  borderLeftColor: presetColor.accentHex,
                }}
              >
                <CardBody className="p-3.5 flex flex-col justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold flex items-center gap-1.5 min-w-0">
                        <LinkSimple
                          weight="fill"
                          size="1em"
                          className={`shrink-0 ${presetColor.text}`}
                        />
                        <span className="truncate">{preset.name}</span>
                      </span>
                      <div className="flex items-center gap-1">
                        {preset.protocols.includes("torrent") && (
                          <StatusBadge size="sm" tone="default">
                            Torrent
                          </StatusBadge>
                        )}
                        {preset.protocols.includes("ddl") && (
                          <StatusBadge size="sm" tone="default">
                            DDL
                          </StatusBadge>
                        )}
                      </div>
                    </div>
                    <p className="text-[11px] text-default-500 leading-relaxed">
                      {locale === "fr" ? preset.description : preset.descriptionEn}
                    </p>
                  </div>

                  <Button
                    size="sm"
                    variant="flat"
                    color="primary"
                    className="w-full font-medium"
                    startContent={<Plus weight="bold" size="1em" />}
                    onPress={() =>
                      void addSource(preset.name, preset.url, {
                        id: preset.id,
                        category: preset.category,
                        protocols: preset.protocols,
                      })
                    }
                  >
                    {t("sources.addAndIndex")}
                  </Button>
                </CardBody>
              </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* Modale ajout source JSON */}
      <Modal
        isOpen={modalOpen}
        onOpenChange={setModalOpen}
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
                {t("sources.modalTitle")}
              </ModalHeader>
              <ModalBody className="py-4 space-y-3">
                <Input
                  label={t("sources.urlLabel")}
                  variant="flat"
                  placeholder="https://hydralinks.cloud/sources/fitgirl.json"
                  value={url}
                  onValueChange={(v) => {
                    setUrl(v);
                    setInspectInfo(null);
                    setInspectError(null);
                  }}
                  classNames={{ input: "font-mono text-xs" }}
                  endContent={
                    <Button
                      size="sm"
                      variant="flat"
                      isLoading={inspecting}
                      isDisabled={!url.trim()}
                      onPress={() => void handleInspect()}
                    >
                      {t("sources.test")}
                    </Button>
                  }
                />
                <Input
                  label={t("sources.nameLabel")}
                  variant="flat"
                  placeholder={t("sources.namePlaceholder")}
                  value={name}
                  onValueChange={setName}
                />

                {inspectInfo && (
                  <div className="flex items-center gap-2 text-xs text-success bg-success/10 rounded-xl px-3 py-2">
                    <CheckCircle weight="fill" size="1.1em" className="shrink-0" />
                    <span>{inspectInfo}</span>
                  </div>
                )}

                {inspectError && (
                  <div className="flex items-center gap-2 text-xs text-danger bg-danger/10 rounded-xl px-3 py-2">
                    <WarningCircle weight="fill" size="1.1em" className="shrink-0" />
                    <span>{inspectError}</span>
                  </div>
                )}

                <div className="surface-subcard rounded-xl p-3 text-[11px] font-mono text-default-500">
                  {t("sources.schemaLabel")}{" "}
                  {"{ name: string, downloads: [{ title, fileSize, uris[], uploadDate }] }"}
                </div>
              </ModalBody>
              <ModalFooter>
                <Button size="sm" variant="flat" onPress={onClose}>
                  {t("common.cancel")}
                </Button>
                <Button
                  size="sm"
                  color="primary"
                  isDisabled={!url.trim()}
                  onPress={() => handleAdd(onClose)}
                >
                  {t("sources.addAndIndex")}
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </div>
  );
}
