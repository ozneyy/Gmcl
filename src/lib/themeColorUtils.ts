import type { ColorThemeDef, ThemeVariantTokens } from "@/lib/themes";
import type { ThemeMode } from "@/types/gmcl";

export interface CustomThemeColors {
  primary?: string;
  icon?: string;
  tertiary?: string;
  bg?: string;
  card?: string;
}

export type CustomThemeField = keyof CustomThemeColors;

export function isValidHex(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value.trim());
}

export function normalizeHex(value: string): string | null {
  const cleaned = value.trim();
  const withHash = cleaned.startsWith("#") ? cleaned : `#${cleaned}`;
  if (/^#[0-9a-fA-F]{3}$/.test(withHash)) {
    const [, r, g, b] = withHash;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return isValidHex(withHash) ? withHash.toLowerCase() : null;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = normalizeHex(hex) ?? "#000000";
  return [
    parseInt(n.slice(1, 3), 16),
    parseInt(n.slice(3, 5), 16),
    parseInt(n.slice(5, 7), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((x) => x.toString(16).padStart(2, "0"))
      .join("")
  );
}

export function rgbStringToHex(rgbStr: string): string {
  const parts = rgbStr.split(",").map((p) => Number(p.trim()));
  if (parts.length !== 3 || parts.some(Number.isNaN)) return "#0f141d";
  return rgbToHex(parts[0], parts[1], parts[2]);
}

export function hexToRgbString(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  return `${r}, ${g}, ${b}`;
}

export function hexToHsl(hex: string): [number, number, number] {
  const [r0, g0, b0] = hexToRgb(hex);
  const r = r0 / 255;
  const g = g0 / 255;
  const b = b0 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }

  return [
    Math.round(h * 360),
    Math.round(s * 100),
    Math.round(l * 1000) / 10,
  ];
}

export function hexToHslString(hex: string): string {
  const [h, s, l] = hexToHsl(hex);
  return `${h} ${s}% ${l}%`;
}

export function hslStringToHex(hsl: string): string {
  const m = hsl.match(/([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/);
  if (!m) return "#6c8db0";
  const h = Number(m[1]) / 360;
  const s = Number(m[2]) / 100;
  const l = Number(m[3]) / 100;

  if (s === 0) {
    const v = l * 255;
    return rgbToHex(v, v, v);
  }

  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return rgbToHex(
    hue2rgb(p, q, h + 1 / 3) * 255,
    hue2rgb(p, q, h) * 255,
    hue2rgb(p, q, h - 1 / 3) * 255
  );
}

export function shiftHexLightness(hex: string, delta: number): string {
  const [h, s, l] = hexToHsl(hex);
  const nextL = Math.max(0, Math.min(100, l + delta));
  return hslStringToHex(`${h} ${s}% ${nextL}%`);
}

export function pickContrastFgHsl(hex: string): string {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.42 ? "240 10% 6%" : "0 0% 100%";
}

export function getThemeOverrideKey(themeId: string, mode: ThemeMode): string {
  return `${themeId}:${mode}`;
}

export function resolveThemeTokens(
  themeDef: ColorThemeDef,
  mode: ThemeMode,
  override?: CustomThemeColors
): ThemeVariantTokens {
  const base = themeDef[mode];
  if (!override) return base;

  const next: ThemeVariantTokens = { ...base };

  if (override.primary && isValidHex(override.primary)) {
    const p600 = shiftHexLightness(override.primary, mode === "dark" ? 8 : -7);
    next.primaryHsl = hexToHslString(override.primary);
    next.primary600Hsl = hexToHslString(p600);
    next.primaryFgHsl = pickContrastFgHsl(override.primary);
    next.chartStroke = override.primary;
  }

  if (override.icon && isValidHex(override.icon)) {
    next.iconHex = override.icon;
    next.secondaryHsl = hexToHslString(override.icon);
    next.secondaryFgHsl = pickContrastFgHsl(override.icon);
    next.chartFill = override.icon;
    if (!override.tertiary) {
      next.chartFillEnd = override.icon;
    }
  }

  if (override.tertiary && isValidHex(override.tertiary)) {
    next.tertiaryHex = override.tertiary;
    next.tertiaryHsl = hexToHslString(override.tertiary);
    next.chartFillEnd = override.tertiary;
  }

  if (override.bg && isValidHex(override.bg)) {
    next.bgHsl = hexToHslString(override.bg);
    next.bgRgb = hexToRgbString(override.bg);
    const step = mode === "dark" ? 4.5 : -4.5;
    next.content1Hsl = hexToHslString(shiftHexLightness(override.bg, step));
    next.content2Hsl = hexToHslString(shiftHexLightness(override.bg, step * 2));
    next.content3Hsl = hexToHslString(shiftHexLightness(override.bg, step * 3));
  }

  if (override.card && isValidHex(override.card)) {
    next.cardTop = override.card;
    next.cardBottom = override.card;
    next.cardBezelBg = override.card;
    next.cardBezelBorder = shiftHexLightness(override.card, mode === "dark" ? -5 : -8);
    next.subcardBg = shiftHexLightness(override.card, mode === "dark" ? 4 : -4);
  }

  return next;
}
