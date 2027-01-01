import { Button, Card, CardBody, Progress } from "@heroui/react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  Archive,
  ArrowSquareOut,
  DownloadSimple,
  Lightning,
  LinkSimple,
  Pause,
  Play,
  Trash,
} from "@phosphor-icons/react";
import { openExternal } from "@/services/tauriBridge";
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
import { getThemeOverrideKey, resolveThemeTokens } from "@/lib/themeColorUtils";
import { formatBytes, formatDownloadEngine, formatEta, formatSpeed } from "@/lib/format";
import { getSourceColor } from "@/lib/sourceColor";
import { useTranslation } from "@/lib/i18n";

export function DownloadsPage() {
  const { downloads, speedHistory, togglePauseDownload, cancelDownload } =
    useAppStore();
  const { theme, colorTheme, customThemeOverrides } = useUiStore();
  const { t, locale } = useTranslation();

  const isLight = theme === "light";
  const accentIconClass = "accent-icon";
  const palette = resolveThemeTokens(
    getColorTheme(colorTheme),
    theme,
    customThemeOverrides[getThemeOverrideKey(colorTheme, theme)]
  );

  const currentSpeedBytes = downloads.reduce(
    (acc, d) => acc + (d.status === "downloading" ? d.speedBytesPerSec : 0),
    0
  );
  const peakMbps = Math.max(...speedHistory.map((p) => p.mbps), 0);
  const totalConnections = downloads.reduce(
    (acc, d) => acc + (d.status === "downloading" ? d.connections : 0),
    0
  );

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

  return (
    <div className="space-y-5 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t("downloads.title")}</h1>
          <p className="text-xs text-default-500">
            {t("downloads.subtitle")}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <StatusBadge
            size="sm"
            tone="primary"
            mono
            icon={<Lightning weight="fill" size="1em" className={accentIconClass} />}
          >
            {formatSpeed(currentSpeedBytes, locale)}
          </StatusBadge>
          <StatusBadge size="sm" tone="tertiary" mono>
            {t("downloads.peak", { speed: peakMbps.toFixed(1) })}
          </StatusBadge>
          <StatusBadge size="sm" tone="default" mono>
            {totalConnections} conn.
          </StatusBadge>
        </div>
      </div>

      {/* Graphique Recharts temps réel */}
      <Card shadow="none" className="surface-card">
        <CardBody className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold flex items-center gap-2">
              <DownloadSimple weight="fill" size="1.2em" className={accentIconClass} />
              {t("downloads.realtimeSpeed")}
            </span>
            <span className="text-xs font-mono tabular-nums text-default-500">
              {t("downloads.refreshRate")}
            </span>
          </div>

          <div className="h-[190px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={speedHistory}
                margin={{ top: 6, right: 8, left: -18, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="speedGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={chartFillColor} stopOpacity={0.24} />
                    <stop offset="95%" stopColor={chartFillColor} stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} vertical={false} />
                <XAxis
                  dataKey="time"
                  stroke={chartAxisColor}
                  fontSize={10}
                  tickLine={false}
                  axisLine={false}
                  interval="preserveStartEnd"
                />
                <YAxis
                  stroke={chartAxisColor}
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  contentStyle={chartTooltipStyle}
                  formatter={(v: number) => [
                    `${v} ${locale === "fr" ? "Mo/s" : "MB/s"}`,
                    t("downloads.throughput"),
                  ]}
                />
                <Area
                  type="monotone"
                  dataKey="mbps"
                  stroke={chartStrokeColor}
                  strokeWidth={2}
                  fill="url(#speedGrad)"
                  activeDot={{
                    r: 4,
                    fill: palette.tertiaryHex ?? chartStrokeColor,
                    strokeWidth: 0,
                  }}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </CardBody>
      </Card>

      {/* File d'attente */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-default-600">
          {t("downloads.queueTitle", { count: downloads.length })}
        </h2>

        {downloads.length === 0 ? (
          <Card shadow="none" className="surface-card">
            <CardBody className="p-10 text-center text-sm text-default-500">
              {t("downloads.empty")}
            </CardBody>
          </Card>
        ) : (
          downloads.map((dl) => {
            const pct =
              dl.status === "extracting"
                ? dl.extractProgress
                : Math.round((dl.downloadedBytes / dl.totalBytes) * 100);
            const srcColor = getSourceColor(dl.sourceName);

            return (
              <Card key={dl.id} shadow="none" className="surface-card">
                <CardBody className="p-4 flex flex-col md:flex-row md:items-center gap-4">
                  <img
                    src={dl.coverUrl}
                    alt={dl.gameTitle}
                    className="w-12 h-16 rounded-lg object-cover bg-content2 shrink-0"
                  />

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">
                          {dl.gameTitle}
                        </div>
                        <div
                          title={dl.releaseTitle}
                          className={`text-xs ${
                            dl.status === "error"
                              ? "text-danger line-clamp-2"
                              : "text-default-500 truncate"
                          }`}
                        >
                          {dl.releaseTitle}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-medium leading-none ${srcColor.text}`}
                        >
                          <LinkSimple weight="fill" size="0.95em" />
                          {dl.sourceName}
                        </span>
                        <StatusBadge tone="default">
                          {formatDownloadEngine(dl.engine)}
                        </StatusBadge>
                        <StatusBadge
                          tone={
                            dl.status === "error"
                              ? "danger"
                              : dl.status === "completed"
                                ? "success"
                                : dl.status === "extracting"
                                  ? "warning"
                                  : dl.status === "paused"
                                    ? "default"
                                    : "primary"
                          }
                          pulse={dl.status === "downloading" || dl.status === "extracting"}
                          icon={
                            dl.status === "extracting" ? (
                              <Archive weight="fill" size="0.95em" />
                            ) : undefined
                          }
                        >
                          {dl.status === "error"
                            ? locale === "fr"
                              ? "Erreur"
                              : "Error"
                            : dl.status === "downloading"
                              ? t("downloads.status.downloading")
                              : dl.status === "extracting"
                                ? t("downloads.status.extracting")
                                : dl.status === "paused"
                                  ? t("downloads.status.paused")
                                  : dl.status === "queued"
                                    ? t("downloads.status.queued")
                                    : t("downloads.status.completed")}
                        </StatusBadge>
                      </div>
                    </div>

                    <Progress
                      size="sm"
                      aria-label={t("downloads.progressLabel", { title: dl.gameTitle })}
                      color={
                        dl.status === "error"
                          ? "danger"
                          : dl.status === "completed" || dl.status === "extracting"
                            ? "success"
                            : "primary"
                      }
                      value={pct}
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-default-500">
                      <span>
                        {formatBytes(dl.downloadedBytes, locale)} / {formatBytes(dl.totalBytes, locale)} ({pct}
                        %)
                      </span>
                      <span className="truncate max-w-xs">{dl.destinationPath}</span>
                      <span>
                        {dl.status === "downloading"
                          ? `${formatSpeed(dl.speedBytesPerSec, locale)} · ETA ${formatEta(dl.etaSeconds)}`
                          : dl.status === "extracting"
                            ? t("downloads.autoExtracting")
                            : "—"}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {dl.status === "error" && dl.uri && (
                      <Button
                        isIconOnly
                        size="sm"
                        variant="flat"
                        aria-label={locale === "fr" ? "Ouvrir le lien dans le navigateur" : "Open link in browser"}
                        onPress={() => void openExternal(dl.uri!)}
                      >
                        <ArrowSquareOut weight="bold" size="1.1em" className={accentIconClass} />
                      </Button>
                    )}
                    {dl.status !== "completed" && dl.status !== "extracting" && dl.status !== "error" && (
                      <Button
                        isIconOnly
                        size="sm"
                        variant="flat"
                        aria-label={t("sidebar.pauseOrResume")}
                        onPress={() => togglePauseDownload(dl.id)}
                      >
                        {dl.status === "downloading" ? (
                          <Pause weight="fill" size="1.1em" className={accentIconClass} />
                        ) : (
                          <Play weight="fill" size="1.1em" className={accentIconClass} />
                        )}
                      </Button>
                    )}
                    <Button
                      isIconOnly
                      size="sm"
                      variant="flat"
                      color="danger"
                      aria-label={t("common.delete")}
                      onPress={() => cancelDownload(dl.id)}
                    >
                      <Trash weight="fill" size="1.1em" />
                    </Button>
                  </div>
                </CardBody>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
