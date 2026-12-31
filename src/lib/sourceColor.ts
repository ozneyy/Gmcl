export interface SourceColor {
  name: string;
  accentHex: string;
  text: string;
  coverText: string;
  badge: string;
  coverBadge: string;
  iconBox: string;
  dot: string;
}

const SOURCE_COLOR_PALETTE: SourceColor[] = [
  {
    name: "sky",
    accentHex: "#38bdf8",
    text: "text-sky-600 dark:text-sky-400",
    coverText: "text-sky-400",
    badge: "bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30",
    coverBadge: "bg-background/80 text-sky-400 border-sky-400/40 backdrop-blur-md",
    iconBox: "bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/25",
    dot: "bg-sky-500",
  },
  {
    name: "emerald",
    accentHex: "#34d399",
    text: "text-emerald-600 dark:text-emerald-400",
    coverText: "text-emerald-400",
    badge: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30",
    coverBadge: "bg-background/80 text-emerald-400 border-emerald-400/40 backdrop-blur-md",
    iconBox: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/25",
    dot: "bg-emerald-500",
  },
  {
    name: "amber",
    accentHex: "#fbbf24",
    text: "text-amber-600 dark:text-amber-400",
    coverText: "text-amber-400",
    badge: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30",
    coverBadge: "bg-background/80 text-amber-400 border-amber-400/40 backdrop-blur-md",
    iconBox: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/25",
    dot: "bg-amber-500",
  },
  {
    name: "rose",
    accentHex: "#fb7185",
    text: "text-rose-600 dark:text-rose-400",
    coverText: "text-rose-400",
    badge: "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30",
    coverBadge: "bg-background/80 text-rose-400 border-rose-400/40 backdrop-blur-md",
    iconBox: "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/25",
    dot: "bg-rose-500",
  },
  {
    name: "violet",
    accentHex: "#a78bfa",
    text: "text-violet-600 dark:text-violet-400",
    coverText: "text-violet-400",
    badge: "bg-violet-500/15 text-violet-600 dark:text-violet-400 border-violet-500/30",
    coverBadge: "bg-background/80 text-violet-400 border-violet-400/40 backdrop-blur-md",
    iconBox: "bg-violet-500/15 text-violet-600 dark:text-violet-400 border-violet-500/25",
    dot: "bg-violet-500",
  },
  {
    name: "cyan",
    accentHex: "#22d3ee",
    text: "text-cyan-600 dark:text-cyan-400",
    coverText: "text-cyan-400",
    badge: "bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border-cyan-500/30",
    coverBadge: "bg-background/80 text-cyan-400 border-cyan-400/40 backdrop-blur-md",
    iconBox: "bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border-cyan-500/25",
    dot: "bg-cyan-500",
  },
  {
    name: "orange",
    accentHex: "#fb923c",
    text: "text-orange-600 dark:text-orange-400",
    coverText: "text-orange-400",
    badge: "bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30",
    coverBadge: "bg-background/80 text-orange-400 border-orange-400/40 backdrop-blur-md",
    iconBox: "bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/25",
    dot: "bg-orange-500",
  },
  {
    name: "fuchsia",
    accentHex: "#e879f9",
    text: "text-fuchsia-600 dark:text-fuchsia-400",
    coverText: "text-fuchsia-400",
    badge: "bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-400 border-fuchsia-500/30",
    coverBadge: "bg-background/80 text-fuchsia-400 border-fuchsia-400/40 backdrop-blur-md",
    iconBox: "bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-400 border-fuchsia-500/25",
    dot: "bg-fuchsia-500",
  },
  {
    name: "lime",
    accentHex: "#a3e635",
    text: "text-lime-600 dark:text-lime-400",
    coverText: "text-lime-400",
    badge: "bg-lime-500/15 text-lime-600 dark:text-lime-400 border-lime-500/30",
    coverBadge: "bg-background/80 text-lime-400 border-lime-400/40 backdrop-blur-md",
    iconBox: "bg-lime-500/15 text-lime-600 dark:text-lime-400 border-lime-500/25",
    dot: "bg-lime-500",
  },
  {
    name: "indigo",
    accentHex: "#818cf8",
    text: "text-indigo-600 dark:text-indigo-400",
    coverText: "text-indigo-400",
    badge: "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30",
    coverBadge: "bg-background/80 text-indigo-400 border-indigo-400/40 backdrop-blur-md",
    iconBox: "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/25",
    dot: "bg-indigo-500",
  },
  {
    name: "teal",
    accentHex: "#2dd4bf",
    text: "text-teal-600 dark:text-teal-400",
    coverText: "text-teal-400",
    badge: "bg-teal-500/15 text-teal-600 dark:text-teal-400 border-teal-500/30",
    coverBadge: "bg-background/80 text-teal-400 border-teal-400/40 backdrop-blur-md",
    iconBox: "bg-teal-500/15 text-teal-600 dark:text-teal-400 border-teal-500/25",
    dot: "bg-teal-500",
  },
  {
    name: "pink",
    accentHex: "#f472b6",
    text: "text-pink-600 dark:text-pink-400",
    coverText: "text-pink-400",
    badge: "bg-pink-500/15 text-pink-600 dark:text-pink-400 border-pink-500/30",
    coverBadge: "bg-background/80 text-pink-400 border-pink-400/40 backdrop-blur-md",
    iconBox: "bg-pink-500/15 text-pink-600 dark:text-pink-400 border-pink-500/25",
    dot: "bg-pink-500",
  },
  {
    name: "yellow",
    accentHex: "#facc15",
    text: "text-yellow-600 dark:text-yellow-400",
    coverText: "text-yellow-400",
    badge: "bg-yellow-500/15 text-yellow-600 dark:text-yellow-400 border-yellow-500/30",
    coverBadge: "bg-background/80 text-yellow-400 border-yellow-400/40 backdrop-blur-md",
    iconBox: "bg-yellow-500/15 text-yellow-600 dark:text-yellow-400 border-yellow-500/25",
    dot: "bg-yellow-500",
  },
  {
    name: "red",
    accentHex: "#f87171",
    text: "text-red-600 dark:text-red-400",
    coverText: "text-red-400",
    badge: "bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30",
    coverBadge: "bg-background/80 text-red-400 border-red-400/40 backdrop-blur-md",
    iconBox: "bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/25",
    dot: "bg-red-500",
  },
];

/**
 * FNV-1a 32-bit hash for deterministic, well-distributed color selection from a source name.
 */
export function hashSourceName(name: string): number {
  const normalized = name.trim().toLowerCase();
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function getSourceColor(name?: string | null): SourceColor {
  const cleaned = name?.trim();
  if (!cleaned) return SOURCE_COLOR_PALETTE[0];
  const idx = hashSourceName(cleaned) % SOURCE_COLOR_PALETTE.length;
  return SOURCE_COLOR_PALETTE[idx];
}
