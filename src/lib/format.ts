import { useUiStore } from "@/stores/useUiStore";
import { translate } from "@/lib/i18n";
import type { Locale } from "@/types/gmcl";

function currentLocale(locale?: Locale): Locale {
  return locale ?? useUiStore.getState().locale;
}

export function formatBytes(bytes: number, locale?: Locale): string {
  const loc = currentLocale(locale);
  const units = loc === "fr" ? ["o", "Ko", "Mo", "Go", "To"] : ["B", "KB", "MB", "GB", "TB"];
  if (!Number.isFinite(bytes) || bytes <= 0) return `0 ${units[0]}`;
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

export function formatSpeed(bytesPerSec: number, locale?: Locale): string {
  const loc = currentLocale(locale);
  const mbUnit = loc === "fr" ? "Mo/s" : "MB/s";
  const gbUnit = loc === "fr" ? "Go/s" : "GB/s";
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return `0 ${mbUnit}`;
  const mb = bytesPerSec / (1024 * 1024);
  if (mb >= 1000) return `${(mb / 1024).toFixed(2)} ${gbUnit}`;
  return `${mb >= 100 ? mb.toFixed(0) : mb.toFixed(1)} ${mbUnit}`;
}

export function formatPlaytime(minutes: number, locale?: Locale): string {
  const loc = currentLocale(locale);
  if (minutes <= 0) return translate(loc, "common.neverPlayed");
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "—";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}

export function formatRelativeDate(iso?: string, locale?: Locale): string {
  const loc = currentLocale(locale);
  if (!iso) return translate(loc, "common.never");
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return translate(loc, "common.agoMin", { n: Math.max(1, mins) });
  const hours = Math.floor(mins / 60);
  if (hours < 24) return translate(loc, "common.agoHours", { n: hours });
  const days = Math.floor(hours / 24);
  if (days === 1) return translate(loc, "common.yesterday");
  if (days < 30) return translate(loc, "common.agoDays", { n: days });
  return new Date(iso).toLocaleDateString(loc === "fr" ? "fr-FR" : "en-US", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatDownloadEngine(engine: string): string {
  const lower = engine.toLowerCase();
  if (lower.includes("real-debrid")) return "Real-Debrid";
  if (lower.includes("torbox")) return "TorBox";
  if (lower.includes("ddl")) return "Direct";
  if (lower.includes("p2p") || lower.includes("librqbit")) return "Torrent";
  return engine.replace(/^(aria2c|librqbit)\s*\((.+)\)$/i, "$2").trim();
}
