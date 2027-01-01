import { useCallback, useEffect, useState } from "react";
import { Button, Card, CardBody, Chip } from "@heroui/react";
import {
  ArrowsClockwise,
  Check,
  Copy,
  FileText,
  FolderOpen,
  Trash,
} from "@phosphor-icons/react";
import { useTranslation } from "@/lib/i18n";
import { formatBytes } from "@/lib/format";
import {
  isTauri,
  logClear,
  logGetInfo,
  logOpenFolder,
  logReadRecent,
  type LogInfo,
} from "@/services/tauriBridge";

const LEVEL_FILTERS = ["ALL", "ERROR", "WARN", "INFO", "DEBUG"] as const;
type LevelFilter = (typeof LEVEL_FILTERS)[number];

function getLineClass(line: string): string {
  if (line.includes("[FATAL]") || line.includes("[ERROR]")) {
    return "text-danger";
  }
  if (line.includes("[WARN ]") || line.includes("[WARN]")) {
    return "text-warning";
  }
  if (line.includes("[DEBUG]") || line.includes("[TRACE]")) {
    return "text-default-400";
  }
  return "text-default-700";
}

export function LogsCard({ accentIconClass }: { accentIconClass: string }) {
  const { t } = useTranslation();
  const [info, setInfo] = useState<LogInfo | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [filter, setFilter] = useState<LevelFilter>("ALL");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(
    async (nextFilter: LevelFilter = filter) => {
      if (!isTauri()) return;
      setLoading(true);
      setError(null);
      try {
        const [meta, recent] = await Promise.all([
          logGetInfo(),
          logReadRecent(250, nextFilter),
        ]);
        setInfo(meta);
        setLines(recent);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [filter]
  );

  useEffect(() => {
    void refresh(filter);
  }, [filter, refresh]);

  const handleCopy = async () => {
    if (!lines.length) return;
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleClear = async () => {
    setError(null);
    try {
      await logClear();
      await refresh(filter);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenFolder = async () => {
    setError(null);
    try {
      await logOpenFolder();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Card shadow="none" className="surface-card">
      <CardBody className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FileText weight="fill" size="1.2em" className={accentIconClass} />
            <div>
              <div className="text-sm font-semibold flex items-center gap-2">
                <span>{t("logs.title")}</span>
                {info && (
                  <Chip size="sm" variant="flat" className="font-mono text-[11px]">
                    {formatBytes(info.sizeBytes)} · {info.lineCount} {t("logs.lines")}
                  </Chip>
                )}
              </div>
              <div className="text-[11px] text-default-500">
                {t("logs.desc")}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant="flat"
              startContent={<FolderOpen weight="bold" size="1.05em" />}
              onPress={() => void handleOpenFolder()}
              isDisabled={!isTauri()}
            >
              {t("logs.openFolder")}
            </Button>
            <Button
              size="sm"
              variant="flat"
              isLoading={loading}
              startContent={!loading && <ArrowsClockwise weight="bold" size="1.05em" />}
              onPress={() => void refresh(filter)}
              isDisabled={!isTauri()}
            >
              {t("logs.refresh")}
            </Button>
            <Button
              size="sm"
              variant="flat"
              startContent={
                copied ? (
                  <Check weight="bold" size="1.05em" className="text-success" />
                ) : (
                  <Copy weight="bold" size="1.05em" />
                )
              }
              onPress={() => void handleCopy()}
              isDisabled={!lines.length}
            >
              {copied ? t("logs.copied") : t("logs.copy")}
            </Button>
            <Button
              size="sm"
              variant="flat"
              color="danger"
              startContent={<Trash weight="bold" size="1.05em" />}
              onPress={() => void handleClear()}
              isDisabled={!isTauri()}
            >
              {t("logs.clear")}
            </Button>
          </div>
        </div>

        {info?.path && (
          <div className="surface-subcard rounded-xl px-3 py-2 text-[11px] font-mono text-default-500 truncate">
            {info.path}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          {LEVEL_FILTERS.map((lvl) => (
            <Button
              key={lvl}
              size="sm"
              radius="full"
              variant={filter === lvl ? "solid" : "flat"}
              color={
                filter === lvl
                  ? lvl === "ERROR"
                    ? "danger"
                    : lvl === "WARN"
                      ? "warning"
                      : "primary"
                  : "default"
              }
              className="h-6 min-w-0 px-2.5 text-[11px] font-mono"
              onPress={() => setFilter(lvl)}
            >
              {lvl === "ALL" ? t("logs.filter.all") : lvl}
            </Button>
          ))}
        </div>

        {error && (
          <div className="rounded-xl border border-danger/30 bg-danger/10 p-2.5 text-[11px] font-mono text-danger">
            {error}
          </div>
        )}

        <div className="rounded-xl border border-default-200/70 bg-content2/70 p-3 max-h-72 overflow-y-auto font-mono text-[11px] leading-relaxed select-text">
          {lines.length === 0 ? (
            <div className="text-default-400 italic">{t("logs.empty")}</div>
          ) : (
            lines.map((line, idx) => (
              <div
                key={idx}
                className={`whitespace-pre-wrap break-all ${getLineClass(line)}`}
              >
                {line}
              </div>
            ))
          )}
        </div>
      </CardBody>
    </Card>
  );
}
