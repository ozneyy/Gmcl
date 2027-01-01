import type { ReactNode } from "react";
import { Chip, Tooltip } from "@heroui/react";
import type { BadgeStyleMode } from "@/types/gmcl";
import { useUiStore } from "@/stores/useUiStore";

export type BadgeTone = "default" | "primary" | "tertiary" | "success" | "warning" | "danger";

export interface StatusBadgeProps {
  children: ReactNode;
  tone?: BadgeTone;
  surface?: "cover" | "inline";
  pulse?: boolean;
  mono?: boolean;
  icon?: ReactNode;
  tooltip?: string;
  size?: "xs" | "sm";
  styleOverride?: BadgeStyleMode;
  className?: string;
  onClick?: () => void;
}

const DOT_BG: Record<BadgeTone, string> = {
  default: "bg-default-400",
  primary: "bg-primary",
  tertiary: "bg-[var(--gmcl-tertiary)]",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
};

const HAIRLINE_INLINE: Record<BadgeTone, string> = {
  default: "bg-content2/80 text-default-600 border-divider",
  primary: "bg-primary/15 text-primary border-primary/30",
  tertiary: "bg-[color-mix(in_srgb,var(--gmcl-tertiary)_14%,transparent)] text-[var(--gmcl-tertiary)] border-[color-mix(in_srgb,var(--gmcl-tertiary)_35%,transparent)]",
  success: "bg-success/15 text-success border-success/30",
  warning: "bg-warning/15 text-warning border-warning/30",
  danger: "bg-danger/15 text-danger border-danger/30",
};

const HAIRLINE_COVER: Record<BadgeTone, string> = {
  default: "bg-background/80 text-default-700 border-white/15 backdrop-blur-md",
  primary: "bg-background/80 text-primary border-primary/45 backdrop-blur-md",
  tertiary: "bg-background/80 text-[var(--gmcl-tertiary)] border-[color-mix(in_srgb,var(--gmcl-tertiary)_45%,transparent)] backdrop-blur-md",
  success: "bg-background/80 text-success border-success/45 backdrop-blur-md",
  warning: "bg-background/80 text-warning border-warning/45 backdrop-blur-md",
  danger: "bg-background/80 text-danger border-danger/45 backdrop-blur-md",
};

const SQUIRCLE_TONE: Record<BadgeTone, string> = {
  default: "text-default-600 border-divider",
  primary: "text-primary border-primary/35",
  tertiary: "text-[var(--gmcl-tertiary)] border-[color-mix(in_srgb,var(--gmcl-tertiary)_38%,transparent)]",
  success: "text-success border-success/35",
  warning: "text-warning border-warning/35",
  danger: "text-danger border-danger/35",
};

const GLASS_TEXT: Record<BadgeTone, string> = {
  default: "text-foreground/90",
  primary: "text-primary",
  tertiary: "text-[var(--gmcl-tertiary)]",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
};

export function PulsingPlayIcon({ size = "1em" }: { size?: string | number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle
        cx="12"
        cy="12"
        r="9.25"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="M10.2 8.1a.6.6 0 0 0-.9.52v6.76a.6.6 0 0 0 .9.52l5.85-3.38a.6.6 0 0 0 0-1.04L10.2 8.1Z"
        fill="#ffffff"
        className="play-triangle-blink"
      />
    </svg>
  );
}

export function StatusBadge({
  children,
  tone = "default",
  surface = "inline",
  pulse = false,
  mono = false,
  icon,
  tooltip,
  size = "xs",
  styleOverride,
  className = "",
  onClick,
}: StatusBadgeProps) {
  const storeStyle = useUiStore((s) => s.badgeStyle);
  const style = styleOverride ?? storeStyle;
  const isCover = surface === "cover";
  const heightCls = size === "sm" ? "h-9" : "h-[30px]";
  const textSizeCls = size === "sm" ? "text-[16px]" : "text-[15px]";
  const monoCls = mono ? "font-mono tabular-nums" : "";
  const interactiveCls = onClick ? "cursor-pointer hover:opacity-90 transition-opacity" : "";

  // 6. ICÔNE SEULE (Sans fond + Tooltip · Library)
  if (style === "icon" && icon) {
    const label = tooltip ?? (typeof children === "string" ? children : undefined);
    const iconSize = isCover || size === "sm" ? "text-[27px]" : "text-[22px]";
    const toneCls =
      tone === "primary"
        ? "text-primary brightness-125"
        : GLASS_TEXT[tone];
    const badgeEl = (
      <span
        onClick={onClick}
        aria-label={label}
        className={`inline-flex items-center justify-center shrink-0 ${iconSize} ${
          isCover ? "drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]" : ""
        } ${toneCls} ${interactiveCls} ${className}`}
      >
        {icon}
      </span>
    );

    return label ? (
      <Tooltip content={label} size="sm" delay={200} closeDelay={0}>
        {badgeEl}
      </Tooltip>
    ) : (
      badgeEl
    );
  }

  // 1. STATUS DOT (Gmcl Specular / Linear) — aussi fallback si style === "icon" sans icône
  if (style === "dot" || style === "icon") {
    const leading =
      icon ? (
        <span
          className={`inline-flex items-center justify-center shrink-0 ${
            pulse ? "animate-pulse" : ""
          } ${GLASS_TEXT[tone]}`}
        >
          {icon}
        </span>
      ) : (
        <span className="relative flex h-2 w-2 shrink-0">
          {pulse && (
            <span
              className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-60 ${DOT_BG[tone]}`}
            />
          )}
          <span
            className={`relative inline-flex rounded-full h-2 w-2 ${DOT_BG[tone]}`}
          />
        </span>
      );
    return (
      <Chip
        size="md"
        radius="sm"
        variant="flat"
        onClick={onClick}
        startContent={leading}
        classNames={{
          base: `${heightCls} px-2.5 gap-1.5 rounded-[10px] border-0 ${
            isCover
              ? "bg-background/70 backdrop-blur-md text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_0_0_1px_rgba(255,255,255,0.06),0_6px_16px_-6px_rgba(0,0,0,0.55)]"
              : "bg-content2/80 text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_0_0_1px_rgba(255,255,255,0.05)]"
          } ${interactiveCls} ${className}`,
          content: `${textSizeCls} font-semibold tracking-tight px-0.5 leading-none ${monoCls}`,
        }}
      >
        {children}
      </Chip>
    );
  }

  // 2. TINTED HAIRLINE (Vercel / Stripe)
  if (style === "hairline") {
    return (
      <Chip
        size="md"
        radius="sm"
        variant="flat"
        onClick={onClick}
        startContent={icon}
        classNames={{
          base: `${heightCls} px-2.5 gap-1.5 rounded-md border ${
            isCover ? HAIRLINE_COVER[tone] : HAIRLINE_INLINE[tone]
          } ${interactiveCls} ${className}`,
          content: `${textSizeCls} font-medium px-0.5 leading-none ${monoCls}`,
        }}
      >
        {children}
      </Chip>
    );
  }

  // 3. SQUIRCLE TECH / MICRO-TAG (Raycast / SteamOS)
  if (style === "squircle") {
    return (
      <Chip
        size="md"
        radius="sm"
        variant="flat"
        onClick={onClick}
        startContent={icon}
        classNames={{
          base: `${heightCls} px-2.5 gap-1.5 rounded-[8px] border ${
            isCover
              ? "bg-background/85 backdrop-blur-md"
              : "bg-content2/90"
          } ${SQUIRCLE_TONE[tone]} ${interactiveCls} ${className}`,
          content: `text-[14px] font-mono uppercase tracking-wider font-semibold px-0.5 leading-none tabular-nums`,
        }}
      >
        {children}
      </Chip>
    );
  }

  // 4. FROSTED GLASS SPECULAR (Apple HUD)
  if (style === "glass") {
    const leading =
      icon ??
      (tone !== "default" ? (
        <span
          className={`inline-block w-[9px] h-[9px] rounded-full shrink-0 ${DOT_BG[tone]} ${
            pulse ? "animate-pulse" : ""
          }`}
        />
      ) : undefined);

    return (
      <Chip
        size="md"
        radius="full"
        variant="flat"
        onClick={onClick}
        startContent={leading}
        classNames={{
          base: `${heightCls} px-3 gap-1.5 border-0 backdrop-blur-xl ${
            isCover
              ? "bg-background/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_2px_10px_rgba(0,0,0,0.35)]"
              : "bg-content2/65 shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_1px_4px_rgba(0,0,0,0.16)]"
          } ${GLASS_TEXT[tone]} ${interactiveCls} ${className}`,
          content: `${textSizeCls} font-medium px-0.5 leading-none ${monoCls}`,
        }}
      >
        {children}
      </Chip>
    );
  }

  // 5. SOFT PILL MINIMAL (HeroUI Flat / Apple Tonal)
  const useSolid = pulse && tone === "primary";
  const isTertiary = tone === "tertiary";
  return (
    <Chip
      size="md"
      radius="full"
      variant={useSolid ? "solid" : "flat"}
      color={isTertiary ? "default" : tone}
      onClick={onClick}
      startContent={icon}
      classNames={{
        base: `${heightCls} px-3 gap-1.5 border-0 ${
          isTertiary
            ? "bg-[color-mix(in_srgb,var(--gmcl-tertiary)_15%,transparent)] text-[var(--gmcl-tertiary)]"
            : ""
        } ${
          isCover && !useSolid ? "backdrop-blur-md bg-background/80" : ""
        } ${interactiveCls} ${className}`,
        content: `${textSizeCls} font-medium px-0.5 leading-none ${monoCls}`,
      }}
    >
      {children}
    </Chip>
  );
}
