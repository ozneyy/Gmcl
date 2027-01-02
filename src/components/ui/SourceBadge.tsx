import type { ReactNode } from "react";
import { Tooltip } from "@heroui/react";
import { LinkSimple } from "@phosphor-icons/react";
import type { Game, GameSource } from "@/types/gmcl";
import { getSourceColor } from "@/lib/sourceColor";

export function FilledHardDriveIcon({
  size = 24,
  className = "",
}: {
  size?: number | string;
  className?: string;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      {/* Plateau supérieur incliné */}
      <path
        fillOpacity="0.65"
        d="M7.24 4h9.52a2 2 0 0 1 1.79 1.11l2.82 5.64H2.63l2.82-5.64A2 2 0 0 1 7.24 4Z"
      />
      {/* Façade avant pleine avec découpes des 2 voyants LED */}
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M2 13.4c0-.77.63-1.4 1.4-1.4h17.2c.77 0 1.4.63 1.4 1.4V18a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-4.6Zm4.25 1.45a1.15 1.15 0 1 0 0 2.3 1.15 1.15 0 0 0 0-2.3Zm4 0a1.15 1.15 0 1 0 0 2.3 1.15 1.15 0 0 0 0-2.3Z"
      />
    </svg>
  );
}

export interface SourceMeta {
  id: GameSource;
  label: string;
  shortLabel: string;
  colorClass: string;
  coverClass: string;
  icon: ReactNode;
}

const SIMPLE_ICONS_BASE = "https://cdn.simpleicons.org";

function RemoteBrandIcon({
  slug,
  color,
  alt,
  size = 15,
}: {
  slug: string;
  color: string;
  alt: string;
  size?: number;
}) {
  return (
    <img
      src={`${SIMPLE_ICONS_BASE}/${slug}/${color.replace("#", "")}`}
      alt={alt}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className="object-contain select-none pointer-events-none"
    />
  );
}

export const GAME_SOURCES: Record<GameSource, SourceMeta> = {
  steam: {
    id: "steam",
    label: "Steam",
    shortLabel: "Steam",
    colorClass: "bg-[#66c0f4]/15 text-[#3b9ad9] dark:text-[#66c0f4] border-[#66c0f4]/30",
    coverClass: "bg-[#0e1a26]/80 text-[#66c0f4] border-[#66c0f4]/40 backdrop-blur-md",
    icon: <RemoteBrandIcon slug="steam" color="66c0f4" alt="Steam" size={30} />,
  },
  gog: {
    id: "gog",
    label: "GOG",
    shortLabel: "GOG",
    colorClass: "bg-[#a855f7]/15 text-[#7e22ce] dark:text-[#c084fc] border-[#a855f7]/30",
    coverClass: "bg-[#1a1026]/80 text-[#c084fc] border-[#a855f7]/40 backdrop-blur-md",
    icon: <RemoteBrandIcon slug="gogdotcom" color="c084fc" alt="GOG" size={30} />,
  },
  epic: {
    id: "epic",
    label: "Epic Games",
    shortLabel: "Epic",
    colorClass: "bg-default-500/15 text-foreground border-default-400/35",
    coverClass: "bg-black/75 text-white border-white/25 backdrop-blur-md",
    icon: <RemoteBrandIcon slug="epicgames" color="e5e7eb" alt="Epic Games" size={30} />,
  },
  riot: {
    id: "riot",
    label: "Riot Games",
    shortLabel: "Riot",
    colorClass: "bg-[#eb0029]/15 text-[#d90429] dark:text-[#ff4655] border-[#eb0029]/35",
    coverClass: "bg-[#26090f]/80 text-[#ff4655] border-[#ff4655]/45 backdrop-blur-md",
    icon: <RemoteBrandIcon slug="riotgames" color="ff4655" alt="Riot Games" size={30} />,
  },
  ubisoft: {
    id: "ubisoft",
    label: "Ubisoft Connect",
    shortLabel: "Ubisoft",
    colorClass: "bg-[#0ea5e9]/15 text-[#0284c7] dark:text-[#38bdf8] border-[#0ea5e9]/30",
    coverClass: "bg-[#0b1f2e]/80 text-[#38bdf8] border-[#0ea5e9]/40 backdrop-blur-md",
    icon: <RemoteBrandIcon slug="ubisoft" color="38bdf8" alt="Ubisoft Connect" size={30} />,
  },
  ea: {
    id: "ea",
    label: "EA App",
    shortLabel: "EA",
    colorClass: "bg-[#f43f5e]/15 text-[#e11d48] dark:text-[#fb7185] border-[#f43f5e]/30",
    coverClass: "bg-[#260d14]/80 text-[#fb7185] border-[#f43f5e]/40 backdrop-blur-md",
    icon: <RemoteBrandIcon slug="ea" color="fb7185" alt="EA App" size={30} />,
  },
  rockstar: {
    id: "rockstar",
    label: "Rockstar Games",
    shortLabel: "Rockstar",
    colorClass: "bg-[#fcaf17]/15 text-[#b45309] dark:text-[#fcaf17] border-[#fcaf17]/35",
    coverClass: "bg-[#261a05]/80 text-[#fcaf17] border-[#fcaf17]/45 backdrop-blur-md",
    icon: <RemoteBrandIcon slug="rockstargames" color="fcaf17" alt="Rockstar Games" size={30} />,
  },
  source: {
    id: "source",
    label: "Source externe",
    shortLabel: "Source",
    colorClass: "bg-primary/15 text-primary border-primary/30",
    coverClass: "bg-background/80 text-primary border-primary/40 backdrop-blur-md",
    icon: <LinkSimple weight="fill" size={30} />,
  },
  local: {
    id: "local",
    label: "Local",
    shortLabel: "Local",
    colorClass: "bg-content2 text-default-600 border-divider",
    coverClass: "bg-background/80 text-default-300 border-white/20 backdrop-blur-md",
    icon: <FilledHardDriveIcon size={30} />,
  },
};

export const GAME_SOURCE_OPTIONS = Object.values(GAME_SOURCES);

export function resolveGameSource(game: Pick<Game, "source" | "steamAppId" | "releases">): GameSource {
  if (game.source) return game.source;
  if (game.steamAppId > 0) return "steam";
  if (game.releases.length > 0) return "source";
  return "local";
}

export function resolveGameSourceName(
  game?: Pick<Game, "sourceName" | "releases">
): string | undefined {
  if (!game) return undefined;
  return game.sourceName?.trim() || game.releases[0]?.sourceName?.trim() || undefined;
}

interface SourceBadgeProps {
  source?: GameSource;
  sourceName?: string;
  game?: Pick<Game, "source" | "sourceName" | "steamAppId" | "releases">;
  size?: "xs" | "sm";
  surface?: "inline" | "cover";
  iconOnly?: boolean;
  className?: string;
}

export function SourceBadge({
  source,
  sourceName,
  game,
  size = "xs",
  surface = "inline",
  iconOnly = true,
  className = "",
}: SourceBadgeProps) {
  const resolved: GameSource =
    source ?? (game ? resolveGameSource(game) : "local");
  const meta = GAME_SOURCES[resolved];
  const resolvedSourceName =
    resolved === "source"
      ? sourceName?.trim() || resolveGameSourceName(game)
      : undefined;
  const dynamicSourceColor =
    resolved === "source" && resolvedSourceName
      ? getSourceColor(resolvedSourceName)
      : null;

  const displayLabel = resolvedSourceName ?? meta.label;
  const displayShortLabel = resolvedSourceName ?? meta.shortLabel;

  const colorCls =
    resolved === "steam"
      ? surface === "cover"
        ? "text-[#66c0f4]"
        : "text-[#3b9ad9] dark:text-[#66c0f4]"
      : resolved === "gog"
      ? surface === "cover"
        ? "text-[#c084fc]"
        : "text-[#7e22ce] dark:text-[#c084fc]"
      : resolved === "epic"
      ? surface === "cover"
        ? "text-white"
        : "text-foreground"
      : resolved === "riot"
      ? surface === "cover"
        ? "text-[#ff4655]"
        : "text-[#d90429] dark:text-[#ff4655]"
      : resolved === "ubisoft"
      ? surface === "cover"
        ? "text-[#38bdf8]"
        : "text-[#0284c7] dark:text-[#38bdf8]"
      : resolved === "ea"
      ? surface === "cover"
        ? "text-[#fb7185]"
        : "text-[#e11d48] dark:text-[#fb7185]"
      : resolved === "rockstar"
      ? surface === "cover"
        ? "text-[#fcaf17]"
        : "text-[#b45309] dark:text-[#fcaf17]"
      : resolved === "source"
      ? dynamicSourceColor
        ? surface === "cover"
          ? dynamicSourceColor.coverText
          : dynamicSourceColor.text
        : "text-primary"
      : surface === "cover"
      ? "text-default-300"
      : "text-default-500";

  const pillSurfaceCls =
    resolved === "source" && dynamicSourceColor
      ? surface === "cover"
        ? dynamicSourceColor.coverBadge
        : dynamicSourceColor.badge
      : surface === "cover"
      ? meta.coverClass
      : meta.colorClass;

  const iconOnlyCls =
    size === "sm"
      ? "w-[38px] h-[38px] [&>svg]:w-[38px] [&>svg]:h-[38px] [&>img]:w-[38px] [&>img]:h-[38px]"
      : "w-[30px] h-[30px] [&>svg]:w-[30px] [&>svg]:h-[30px] [&>img]:w-[30px] [&>img]:h-[30px]";

  const el = iconOnly ? (
    <span
      aria-label={`Source : ${displayLabel}`}
      className={`inline-flex items-center justify-center shrink-0 select-none ${iconOnlyCls} ${
        surface === "cover" ? "drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]" : ""
      } ${colorCls} ${className}`}
    >
      {meta.icon}
    </span>
  ) : (
    <span
      aria-label={`Source : ${displayLabel}`}
      className={`inline-flex items-center justify-center shrink-0 border leading-none select-none ${
        size === "sm"
          ? "h-6 px-2 gap-1.5 rounded-md text-[11px] font-semibold"
          : "h-[18px] px-1.5 gap-1 rounded text-[10px] font-semibold"
      } ${pillSurfaceCls} ${className}`}
    >
      <span className="shrink-0 inline-flex items-center [&>svg]:w-3 [&>svg]:h-3 [&>img]:w-3 [&>img]:h-3">
        {meta.icon}
      </span>
      <span className="truncate">{size === "sm" ? displayLabel : displayShortLabel}</span>
    </span>
  );

  return (
    <Tooltip content={`Source : ${displayLabel}`} size="sm" delay={250} closeDelay={0}>
      {el}
    </Tooltip>
  );
}
