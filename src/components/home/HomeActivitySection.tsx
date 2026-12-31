import { useMemo } from "react";
import { Card, CardBody } from "@heroui/react";
import {
  Clock,
  GameController,
  HardDrive,
  Trophy,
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
import { formatBytes, formatPlaytime } from "@/lib/format";
import { useTranslation } from "@/lib/i18n";

export function HomeActivitySection() {
  const { games } = useAppStore();
  const { theme, colorTheme, openGame } = useUiStore();
  const { t, locale } = useTranslation();

  const days = useMemo(
    () => [
      t("days.mon"),
      t("days.tue"),
      t("days.wed"),
      t("days.thu"),
      t("days.fri"),
      t("days.sat"),
      t("days.sun"),
    ],
    [t]
  );

  const isLight = theme === "light";
  const accentIconClass = "accent-icon";
  const palette = getColorTheme(colorTheme)[theme];

  const { weeklyTotals, totalWeekHours, avgDailyHours, peakDay } = useMemo(() => {
    const totals = days.map((day, i) => ({
      day,
      heures: Number(
        (
          games.reduce(
            (acc, g) => acc + (g.weeklyActivity[i]?.minutes ?? 0),
            0
          ) / 60
        ).toFixed(1)
      ),
    }));
    const sum = totals.reduce((acc, d) => acc + d.heures, 0);
    const peak = totals.reduce(
      (best, cur) => (cur.heures > best.heures ? cur : best),
      totals[0]
    );
    return {
      weeklyTotals: totals,
      totalWeekHours: sum.toFixed(1),
      avgDailyHours: (sum / 7).toFixed(1),
      peakDay: peak,
    };
  }, [games, days]);

  const { topPlayed, maxMinutes, totalPlaytimeMinutes, installedCount, totalDiskBytes } =
    useMemo(() => {
      const sorted = [...games]
        .filter((g) => g.playtimeMinutes > 0)
        .sort((a, b) => b.playtimeMinutes - a.playtimeMinutes);
      const top = sorted.slice(0, 3);
      return {
        topPlayed: top,
        maxMinutes: top[0]?.playtimeMinutes ?? 1,
        totalPlaytimeMinutes: games.reduce(
          (acc, g) => acc + g.playtimeMinutes,
          0
        ),
        installedCount: games.filter((g) => g.installed).length,
        totalDiskBytes: games.reduce(
          (acc, g) => acc + (g.installed ? g.diskSizeBytes ?? 0 : 0),
          0
        ),
      };
    }, [games]);

  const chartStrokeColor = palette.chartStroke;
  const chartFillColor = palette.chartFill;
  const chartGridColor = isLight
    ? "rgba(15,23,42,0.08)"
    : "rgba(148,163,184,0.08)";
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
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Graphique activité 7 derniers jours */}
      <Card shadow="none" className="surface-card lg:col-span-8">
        <CardBody className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock weight="fill" size="1.2em" className={accentIconClass} />
              <span className="text-sm font-semibold">
                {t("home.activity.title")}
              </span>
            </div>

            <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-default-500">
              <span>
                {t("home.activity.total")} <strong className="text-foreground">{totalWeekHours} h</strong>
              </span>
              <span className="hidden sm:inline opacity-40">·</span>
              <span className="hidden sm:inline">
                {t("home.activity.avg", { hours: avgDailyHours })}
              </span>
              {peakDay && peakDay.heures > 0 && (
                <>
                  <span className="hidden sm:inline opacity-40">·</span>
                  <span className="hidden sm:inline">
                    {t("home.activity.peak", { day: peakDay.day, hours: peakDay.heures })}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="h-[185px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={weeklyTotals}
                margin={{ top: 8, right: 8, left: -24, bottom: 0 }}
              >
                <defs>
                  <linearGradient
                    id="homeActivityGrad"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop
                      offset="5%"
                      stopColor={chartFillColor}
                      stopOpacity={0.38}
                    />
                    <stop
                      offset="95%"
                      stopColor={palette.chartFillEnd}
                      stopOpacity={0.03}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={chartGridColor}
                  vertical={false}
                />
                <XAxis
                  dataKey="day"
                  stroke={chartAxisColor}
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  stroke={chartAxisColor}
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  unit="h"
                />
                <Tooltip
                  contentStyle={chartTooltipStyle}
                  formatter={(val: number) => [`${val} h`, t("home.activity.playtime")]}
                />
                <Area
                  type="monotone"
                  dataKey="heures"
                  stroke={chartStrokeColor}
                  strokeWidth={2}
                  fill="url(#homeActivityGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </CardBody>
      </Card>

      {/* Résumé & Top 3 jeux les plus joués */}
      <Card shadow="none" className="surface-card lg:col-span-4">
        <CardBody className="p-4 flex flex-col justify-between gap-3.5 h-full">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Trophy weight="fill" size="1.15em" className={accentIconClass} />
              <span className="text-sm font-semibold">{t("home.activity.mostPlayed")}</span>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-default-500">
              {t("home.activity.totalPlaytime", { time: formatPlaytime(totalPlaytimeMinutes, locale) })}
            </span>
          </div>

          <div className="space-y-2.5 flex-1">
            {topPlayed.length > 0 ? (
              topPlayed.map((game) => {
                const ratio = Math.max(
                  8,
                  Math.round((game.playtimeMinutes / maxMinutes) * 100)
                );
                return (
                  <button
                    key={game.id}
                    type="button"
                    onClick={() => openGame(game.id)}
                    className="w-full surface-subcard hover:bg-content2/80 transition-colors rounded-xl p-2 flex items-center gap-2.5 text-left"
                  >
                    <img
                      src={game.coverUrl}
                      alt={game.title}
                      className="w-8 h-10 rounded-md object-cover bg-content2 shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-foreground truncate">
                          {game.title}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-default-500 shrink-0">
                          {formatPlaytime(game.playtimeMinutes, locale)}
                        </span>
                      </div>
                      <div className="h-1 w-full rounded-full bg-content3/70 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-primary transition-all"
                          style={{ width: `${ratio}%` }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })
            ) : (
              <div className="surface-subcard rounded-xl p-4 text-center text-xs text-default-500">
                {t("home.activity.empty")}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-0.5 text-[11px] text-default-500">
            <div className="surface-subcard rounded-lg px-2.5 py-1.5 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5">
                <GameController
                  weight="fill"
                  size="1em"
                  className={accentIconClass}
                />
                {t("home.activity.installed")}
              </span>
              <span className="font-mono tabular-nums font-semibold text-foreground">
                {installedCount}
              </span>
            </div>
            <div className="surface-subcard rounded-lg px-2.5 py-1.5 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5">
                <HardDrive
                  weight="fill"
                  size="1em"
                  className={accentIconClass}
                />
                {t("home.activity.disk")}
              </span>
              <span className="font-mono tabular-nums font-semibold text-foreground">
                {formatBytes(totalDiskBytes, locale)}
              </span>
            </div>
          </div>
        </CardBody>
      </Card>
    </section>
  );
}
