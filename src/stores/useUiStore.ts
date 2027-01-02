import { create } from "zustand";
import type {
  BadgeStyleMode,
  CardStyleMode,
  DividerStyleMode,
  FontFamilyMode,
  Locale,
  NavRoute,
  SettingsSectionId,
  ThemeMode,
} from "@/types/gmcl";
import { COLOR_THEMES, type ColorThemeId } from "@/lib/themes";
import {
  getThemeOverrideKey,
  type CustomThemeColors,
  type CustomThemeField,
} from "@/lib/themeColorUtils";

export const FONT_FAMILY_ORDER: FontFamilyMode[] = ["geist", "inter", "system"];

export const FONT_FAMILY_META: Record<
  FontFamilyMode,
  { label: string; subtitle: string; stack: string }
> = {
  geist: {
    label: "Geist",
    subtitle: "Vercel · nette et technique",
    stack: '"Geist", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
  inter: {
    label: "Inter",
    subtitle: "Linear / Raycast · neutre et précise",
    stack: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
  system: {
    label: "Système",
    subtitle: "Segoe UI / SF Pro · 100 % natif",
    stack: '-apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", sans-serif',
  },
};

export const CARD_STYLE_ORDER: CardStyleMode[] = ["linear", "bezel", "tonal"];
export const CARD_STYLE_LABEL: Record<CardStyleMode, string> = {
  linear: "Reflet",
  bezel: "Biseau",
  tonal: "Pur",
};

export const BADGE_STYLE_ORDER: BadgeStyleMode[] = [
  "dot",
  "hairline",
  "squircle",
  "glass",
  "pill",
  "icon",
];

export const BADGE_STYLE_META: Record<
  BadgeStyleMode,
  { label: string; subtitle: string }
> = {
  dot: {
    label: "1. Status Dot",
    subtitle: "Point lumineux · HeroUI / Linear",
  },
  hairline: {
    label: "2. Tinted Hairline",
    subtitle: "Fond teinté + bordure fine · Vercel",
  },
  squircle: {
    label: "3. Squircle Tech",
    subtitle: "Micro-tag mono · Raycast / SteamOS",
  },
  glass: {
    label: "4. Frosted Glass",
    subtitle: "Verre dépoli + reflet · Apple HUD",
  },
  pill: {
    label: "5. Soft Pill",
    subtitle: "Pilule tonale pure · HeroUI Flat",
  },
  icon: {
    label: "6. Icône seule",
    subtitle: "Symbole compact + tooltip · Library",
  },
};

export const DIVIDER_STYLE_ORDER: DividerStyleMode[] = [
  "default",
  "canvas",
  "tonal",
  "fade",
  "groove",
  "shadow",
  "accent",
];

export const DIVIDER_STYLE_META: Record<
  DividerStyleMode,
  { label: string; subtitle: string }
> = {
  default: {
    label: "0. Actuel",
    subtitle: "Trait plein classique · border-divider",
  },
  canvas: {
    label: "1. Floating Canvas",
    subtitle: "Signature Gmcl · adaptatif thème & carte",
  },
  tonal: {
    label: "2. Tonal Pure",
    subtitle: "Zéro trait, contraste de fond · Apple",
  },
  fade: {
    label: "3. Hairline Fade",
    subtitle: "Dégradé 1px évanescent · Raycast / Vercel",
  },
  groove: {
    label: "4. Etched Groove",
    subtitle: "Double rainure gravée · macOS / Hardware",
  },
  shadow: {
    label: "5. Soft Shadow",
    subtitle: "Zéro bordure, ombre douce · Spotify",
  },
  accent: {
    label: "6. Accent Hairline",
    subtitle: "Trait 1px teinté au thème actif",
  },
};

export interface NavHistoryEntry {
  route: NavRoute;
  selectedGameId: string | null;
}

interface GmclHistoryState extends NavHistoryEntry {
  gmcl: true;
  index: number;
}

function isGmclHistoryState(state: unknown): state is GmclHistoryState {
  if (!state || typeof state !== "object") return false;
  const s = state as Partial<GmclHistoryState>;
  return s.gmcl === true && typeof s.route === "string" && typeof s.index === "number";
}

function isSameEntry(a: NavHistoryEntry, b: NavHistoryEntry): boolean {
  return a.route === b.route && a.selectedGameId === b.selectedGameId;
}

function pushBrowserHistory(entry: NavHistoryEntry, index: number): void {
  if (typeof window === "undefined") return;
  const state: GmclHistoryState = {
    gmcl: true,
    route: entry.route,
    selectedGameId: entry.selectedGameId,
    index,
  };
  window.history.pushState(state, "", window.location.href);
}

interface UiState {
  locale: Locale;
  fontFamily: FontFamilyMode;
  theme: ThemeMode;
  colorTheme: ColorThemeId;
  customThemeOverrides: Record<string, CustomThemeColors>;
  cardStyle: CardStyleMode;
  badgeStyle: BadgeStyleMode;
  dividerStyle: DividerStyleMode;
  activeSettingsSection: SettingsSectionId;
  highlightedSettingId: string | null;
  dimFreeToPlay: boolean;
  dimUnavailable: boolean;
  deprioritizeFreeToPlay: boolean;
  hideFreeToPlayInTrending: boolean;
  devMenuOpen: boolean;
  sidebarCollapsed: boolean;
  route: NavRoute;
  selectedGameId: string | null;
  historyStack: NavHistoryEntry[];
  historyIndex: number;
  libraryViewMode: "grid" | "list";
  commandOpen: boolean;
  releasesModalGameId: string | null;
  addGameModalOpen: boolean;
  addGameModalTab: "launchers" | "folder" | "manual";
  setLocale: (locale: Locale) => void;
  setFontFamily: (font: FontFamilyMode) => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setColorTheme: (colorTheme: ColorThemeId) => void;
  setCustomThemeColor: (
    themeId: ColorThemeId,
    mode: ThemeMode,
    field: CustomThemeField,
    hex: string | undefined
  ) => void;
  resetCustomThemeColors: (themeId: ColorThemeId, mode: ThemeMode) => void;
  setCardStyle: (style: CardStyleMode) => void;
  cycleCardStyle: () => void;
  setBadgeStyle: (style: BadgeStyleMode) => void;
  cycleBadgeStyle: () => void;
  setDividerStyle: (style: DividerStyleMode) => void;
  cycleDividerStyle: () => void;
  setActiveSettingsSection: (section: SettingsSectionId) => void;
  openSettingsSection: (section: SettingsSectionId, settingId?: string) => void;
  clearHighlightedSetting: () => void;
  setDimFreeToPlay: (enabled: boolean) => void;
  setDimUnavailable: (enabled: boolean) => void;
  setDeprioritizeFreeToPlay: (enabled: boolean) => void;
  setHideFreeToPlayInTrending: (enabled: boolean) => void;
  setDevMenuOpen: (open: boolean) => void;
  toggleDevMenu: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;
  initHistory: () => void;
  applyHistoryState: (state: unknown) => void;
  navigate: (route: NavRoute) => void;
  openGame: (gameId: string) => void;
  goBack: (fallbackRoute?: NavRoute) => void;
  setLibraryViewMode: (mode: "grid" | "list") => void;
  setCommandOpen: (open: boolean) => void;
  openReleasesModal: (gameId: string | null) => void;
  setAddGameModalOpen: (
    open: boolean,
    tab?: "launchers" | "folder" | "manual"
  ) => void;
}

const getInitialLocale = (): Locale => {
  if (typeof window === "undefined") return "en";
  const saved = localStorage.getItem("gmcl_locale");
  return saved === "fr" || saved === "en" ? saved : "en";
};

const getInitialFontFamily = (): FontFamilyMode => {
  if (typeof window === "undefined") return "geist";
  const saved = localStorage.getItem("gmcl_font_family");
  return FONT_FAMILY_ORDER.includes(saved as FontFamilyMode)
    ? (saved as FontFamilyMode)
    : "geist";
};

const getInitialTheme = (): ThemeMode => {
  if (typeof window === "undefined") return "dark";
  return localStorage.getItem("gmcl_theme") === "light" ? "light" : "dark";
};

const getInitialColorTheme = (): ColorThemeId => {
  if (typeof window === "undefined") return "slate";
  const saved = localStorage.getItem("gmcl_color_theme");
  return COLOR_THEMES.some((t) => t.id === saved) ? (saved as ColorThemeId) : "slate";
};

const getInitialCustomThemeOverrides = (): Record<string, CustomThemeColors> => {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem("gmcl_custom_theme_overrides");
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};

const getInitialCardStyle = (): CardStyleMode => {
  if (typeof window === "undefined") return "linear";
  const saved = localStorage.getItem("gmcl_card_style");
  return saved === "linear" || saved === "bezel" || saved === "tonal"
    ? saved
    : "linear";
};

const getInitialBadgeStyle = (): BadgeStyleMode => {
  if (typeof window === "undefined") return "dot";
  const saved = localStorage.getItem("gmcl_badge_style");
  return BADGE_STYLE_ORDER.includes(saved as BadgeStyleMode)
    ? (saved as BadgeStyleMode)
    : "dot";
};

const getInitialDividerStyle = (): DividerStyleMode => {
  if (typeof window === "undefined") return "canvas";
  const saved = localStorage.getItem("gmcl_divider_style");
  return DIVIDER_STYLE_ORDER.includes(saved as DividerStyleMode)
    ? (saved as DividerStyleMode)
    : "canvas";
};

const SETTINGS_SECTION_IDS: SettingsSectionId[] = [
  "appearance",
  "catalog",
  "overlay",
  "engine",
  "debrid",
  "cloud",
  "artworks",
  "updates",
  "logs",
];

const getInitialSettingsSection = (): SettingsSectionId => {
  if (typeof window === "undefined") return "appearance";
  const saved = sessionStorage.getItem("gmcl_settings_section");
  return SETTINGS_SECTION_IDS.includes(saved as SettingsSectionId)
    ? (saved as SettingsSectionId)
    : "appearance";
};

const getInitialBooleanPref = (key: string, fallback = true): boolean => {
  if (typeof window === "undefined") return fallback;
  const saved = localStorage.getItem(key);
  if (saved === "true") return true;
  if (saved === "false") return false;
  return fallback;
};

export const useUiStore = create<UiState>((set, get) => ({
  locale: getInitialLocale(),
  fontFamily: getInitialFontFamily(),
  theme: getInitialTheme(),
  colorTheme: getInitialColorTheme(),
  customThemeOverrides: getInitialCustomThemeOverrides(),
  cardStyle: getInitialCardStyle(),
  badgeStyle: getInitialBadgeStyle(),
  dividerStyle: getInitialDividerStyle(),
  activeSettingsSection: getInitialSettingsSection(),
  highlightedSettingId: null,
  dimFreeToPlay: getInitialBooleanPref("gmcl_dim_free_to_play", true),
  dimUnavailable: getInitialBooleanPref("gmcl_dim_unavailable", true),
  deprioritizeFreeToPlay: getInitialBooleanPref("gmcl_deprioritize_f2p", false),
  hideFreeToPlayInTrending: getInitialBooleanPref("gmcl_hide_f2p_trending", false),
  devMenuOpen: false,
  sidebarCollapsed: getInitialBooleanPref("gmcl_sidebar_collapsed", false),
  route: "home",
  selectedGameId: "cyberpunk-2077",
  historyStack: [{ route: "home", selectedGameId: "cyberpunk-2077" }],
  historyIndex: 0,
  libraryViewMode: "grid",
  commandOpen: false,
  releasesModalGameId: null,
  addGameModalOpen: false,
  addGameModalTab: "launchers",

  setLocale: (locale) => {
    localStorage.setItem("gmcl_locale", locale);
    set({ locale });
  },

  setSidebarCollapsed: (collapsed) => {
    localStorage.setItem("gmcl_sidebar_collapsed", String(collapsed));
    set({ sidebarCollapsed: collapsed });
  },

  toggleSidebar: () => {
    const next = !get().sidebarCollapsed;
    localStorage.setItem("gmcl_sidebar_collapsed", String(next));
    set({ sidebarCollapsed: next });
  },

  setFontFamily: (fontFamily) => {
    localStorage.setItem("gmcl_font_family", fontFamily);
    set({ fontFamily });
  },

  setTheme: (theme) => {
    localStorage.setItem("gmcl_theme", theme);
    set({ theme });
  },

  toggleTheme: () => {
    const next: ThemeMode = get().theme === "dark" ? "light" : "dark";
    localStorage.setItem("gmcl_theme", next);
    set({ theme: next });
  },

  setColorTheme: (colorTheme) => {
    localStorage.setItem("gmcl_color_theme", colorTheme);
    set({ colorTheme });
  },

  setCustomThemeColor: (themeId, mode, field, hex) => {
    const key = getThemeOverrideKey(themeId, mode);
    const prev = get().customThemeOverrides;
    const current = { ...(prev[key] ?? {}) };
    if (hex) {
      current[field] = hex;
    } else {
      delete current[field];
    }
    const next = { ...prev };
    if (Object.keys(current).length > 0) {
      next[key] = current;
    } else {
      delete next[key];
    }
    localStorage.setItem("gmcl_custom_theme_overrides", JSON.stringify(next));
    set({ customThemeOverrides: next });
  },

  resetCustomThemeColors: (themeId, mode) => {
    const key = getThemeOverrideKey(themeId, mode);
    const prev = get().customThemeOverrides;
    if (!prev[key]) return;
    const next = { ...prev };
    delete next[key];
    localStorage.setItem("gmcl_custom_theme_overrides", JSON.stringify(next));
    set({ customThemeOverrides: next });
  },

  setCardStyle: (cardStyle) => {
    localStorage.setItem("gmcl_card_style", cardStyle);
    set({ cardStyle });
  },

  cycleCardStyle: () => {
    const current = get().cardStyle;
    const idx = CARD_STYLE_ORDER.indexOf(current);
    const next = CARD_STYLE_ORDER[(idx + 1) % CARD_STYLE_ORDER.length];
    localStorage.setItem("gmcl_card_style", next);
    set({ cardStyle: next });
  },

  setBadgeStyle: (badgeStyle) => {
    localStorage.setItem("gmcl_badge_style", badgeStyle);
    set({ badgeStyle });
  },

  cycleBadgeStyle: () => {
    const current = get().badgeStyle;
    const idx = BADGE_STYLE_ORDER.indexOf(current);
    const next = BADGE_STYLE_ORDER[(idx + 1) % BADGE_STYLE_ORDER.length];
    localStorage.setItem("gmcl_badge_style", next);
    set({ badgeStyle: next });
  },

  setDividerStyle: (dividerStyle) => {
    localStorage.setItem("gmcl_divider_style", dividerStyle);
    set({ dividerStyle });
  },

  cycleDividerStyle: () => {
    const current = get().dividerStyle;
    const idx = DIVIDER_STYLE_ORDER.indexOf(current);
    const next = DIVIDER_STYLE_ORDER[(idx + 1) % DIVIDER_STYLE_ORDER.length];
    localStorage.setItem("gmcl_divider_style", next);
    set({ dividerStyle: next });
  },

  setActiveSettingsSection: (activeSettingsSection) => {
    sessionStorage.setItem("gmcl_settings_section", activeSettingsSection);
    set({ activeSettingsSection });
  },

  openSettingsSection: (section, settingId) => {
    sessionStorage.setItem("gmcl_settings_section", section);
    set({
      activeSettingsSection: section,
      highlightedSettingId: settingId ?? null,
    });
    if (get().route !== "settings") {
      get().navigate("settings");
    }
  },

  clearHighlightedSetting: () => set({ highlightedSettingId: null }),

  setDimFreeToPlay: (dimFreeToPlay) => {
    localStorage.setItem("gmcl_dim_free_to_play", String(dimFreeToPlay));
    set({ dimFreeToPlay });
  },

  setDimUnavailable: (dimUnavailable) => {
    localStorage.setItem("gmcl_dim_unavailable", String(dimUnavailable));
    set({ dimUnavailable });
  },

  setDeprioritizeFreeToPlay: (deprioritizeFreeToPlay) => {
    localStorage.setItem("gmcl_deprioritize_f2p", String(deprioritizeFreeToPlay));
    set({ deprioritizeFreeToPlay });
  },

  setHideFreeToPlayInTrending: (hideFreeToPlayInTrending) => {
    localStorage.setItem("gmcl_hide_f2p_trending", String(hideFreeToPlayInTrending));
    set({ hideFreeToPlayInTrending });
  },

  setDevMenuOpen: (devMenuOpen) => set({ devMenuOpen }),

  toggleDevMenu: () => set({ devMenuOpen: !get().devMenuOpen }),

  initHistory: () => {
    if (typeof window === "undefined") return;
    if (isGmclHistoryState(window.history.state)) {
      const { route, selectedGameId, index } = window.history.state;
      set({
        route,
        selectedGameId,
        historyIndex: Math.max(0, index),
      });
      return;
    }
    const { route, selectedGameId } = get();
    const initial: GmclHistoryState = {
      gmcl: true,
      route,
      selectedGameId,
      index: 0,
    };
    window.history.replaceState(initial, "", window.location.href);
    set({
      historyStack: [{ route, selectedGameId }],
      historyIndex: 0,
    });
  },

  applyHistoryState: (state) => {
    if (!isGmclHistoryState(state)) return;
    const { route, selectedGameId, index } = state;
    const currentStack = get().historyStack;
    const nextStack = currentStack.slice();
    nextStack[index] = { route, selectedGameId };
    set({
      route,
      selectedGameId,
      historyIndex: Math.max(0, index),
      historyStack: nextStack,
    });
  },

  navigate: (route) => {
    const { route: currentRoute, selectedGameId, historyStack, historyIndex } = get();
    const nextEntry: NavHistoryEntry = { route, selectedGameId };
    if (isSameEntry({ route: currentRoute, selectedGameId }, nextEntry)) return;

    const nextStack = [...historyStack.slice(0, historyIndex + 1), nextEntry];
    const nextIndex = nextStack.length - 1;
    pushBrowserHistory(nextEntry, nextIndex);
    set({
      route,
      historyStack: nextStack,
      historyIndex: nextIndex,
    });
  },

  openGame: (gameId) => {
    const { route: currentRoute, selectedGameId, historyStack, historyIndex } = get();
    const nextEntry: NavHistoryEntry = { route: "game", selectedGameId: gameId };
    if (isSameEntry({ route: currentRoute, selectedGameId }, nextEntry)) return;

    const nextStack = [...historyStack.slice(0, historyIndex + 1), nextEntry];
    const nextIndex = nextStack.length - 1;
    pushBrowserHistory(nextEntry, nextIndex);
    set({
      selectedGameId: gameId,
      route: "game",
      historyStack: nextStack,
      historyIndex: nextIndex,
    });
  },

  goBack: (fallbackRoute) => {
    const { historyIndex, route } = get();
    if (historyIndex > 0 && typeof window !== "undefined") {
      window.history.back();
      return;
    }
    if (fallbackRoute && route !== fallbackRoute) {
      get().navigate(fallbackRoute);
    }
  },

  setLibraryViewMode: (libraryViewMode) => set({ libraryViewMode }),

  setCommandOpen: (commandOpen) => set({ commandOpen }),

  openReleasesModal: (releasesModalGameId) => set({ releasesModalGameId }),

  setAddGameModalOpen: (addGameModalOpen, tab) =>
    set((state) => ({
      addGameModalOpen,
      addGameModalTab: tab ?? state.addGameModalTab,
    })),
}));
