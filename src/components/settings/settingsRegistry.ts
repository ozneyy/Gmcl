import {
  ArrowsClockwise,
  Cloud,
  DownloadSimple,
  Eye,
  FileText,
  Gauge,
  Images,
  Lightning,
  Palette,
  type Icon,
} from "@phosphor-icons/react";
import type { TranslationKey } from "@/lib/i18n";
import type { SettingsSectionId } from "@/types/gmcl";

export type SettingsGroupId = "interface" | "gaming" | "services" | "system";

export interface SettingsGroupDef {
  id: SettingsGroupId;
  labelKey: TranslationKey;
}

export interface SettingsSectionDef {
  id: SettingsSectionId;
  group: SettingsGroupId;
  labelKey: TranslationKey;
  descKey: TranslationKey;
  icon: Icon;
}

export interface SettingsSearchEntry {
  id: string;
  section: SettingsSectionId;
  titleKey: TranslationKey;
  descKey?: TranslationKey;
  keywords: string[];
}

export const SETTINGS_GROUPS: SettingsGroupDef[] = [
  { id: "interface", labelKey: "settings.group.interface" },
  { id: "gaming", labelKey: "settings.group.gaming" },
  { id: "services", labelKey: "settings.group.services" },
  { id: "system", labelKey: "settings.group.system" },
];

export const SETTINGS_SECTIONS: SettingsSectionDef[] = [
  {
    id: "appearance",
    group: "interface",
    labelKey: "settings.section.appearance",
    descKey: "settings.section.appearanceDesc",
    icon: Palette,
  },
  {
    id: "catalog",
    group: "interface",
    labelKey: "settings.section.catalog",
    descKey: "settings.section.catalogDesc",
    icon: Eye,
  },
  {
    id: "overlay",
    group: "gaming",
    labelKey: "settings.section.overlay",
    descKey: "settings.section.overlayDesc",
    icon: Gauge,
  },
  {
    id: "engine",
    group: "services",
    labelKey: "settings.section.engine",
    descKey: "settings.section.engineDesc",
    icon: DownloadSimple,
  },
  {
    id: "debrid",
    group: "services",
    labelKey: "settings.section.debrid",
    descKey: "settings.section.debridDesc",
    icon: Lightning,
  },
  {
    id: "cloud",
    group: "services",
    labelKey: "settings.section.cloud",
    descKey: "settings.section.cloudDesc",
    icon: Cloud,
  },
  {
    id: "artworks",
    group: "services",
    labelKey: "settings.section.artworks",
    descKey: "settings.section.artworksDesc",
    icon: Images,
  },
  {
    id: "updates",
    group: "system",
    labelKey: "settings.section.updates",
    descKey: "settings.section.updatesDesc",
    icon: ArrowsClockwise,
  },
  {
    id: "logs",
    group: "system",
    labelKey: "settings.section.logs",
    descKey: "settings.section.logsDesc",
    icon: FileText,
  },
];

export const SETTINGS_SEARCH_INDEX: SettingsSearchEntry[] = [
  // Interface - Appearance
  {
    id: "appearance.themes",
    section: "appearance",
    titleKey: "settings.themes.title",
    keywords: ["theme", "thème", "couleur", "color", "palette", "accent", "custom"],
  },
  {
    id: "appearance.mode",
    section: "appearance",
    titleKey: "settings.mode.title",
    keywords: ["dark", "light", "sombre", "clair", "mode", "nuit", "jour"],
  },
  {
    id: "appearance.cardStyle",
    section: "appearance",
    titleKey: "settings.cardStyle.title",
    keywords: ["carte", "card", "linear", "bezel", "tonal", "reflet", "biseau", "pur"],
  },
  {
    id: "appearance.divider",
    section: "appearance",
    titleKey: "settings.divider.title",
    keywords: ["separateur", "séparateur", "divider", "bordure", "canvas", "cadre"],
  },
  {
    id: "appearance.language",
    section: "appearance",
    titleKey: "settings.language.title",
    descKey: "settings.language.desc",
    keywords: ["langue", "language", "locale", "français", "french", "english", "anglais"],
  },
  // Interface - Catalog & Cards
  {
    id: "catalog.dimF2p",
    section: "catalog",
    titleKey: "settings.cards.dimF2p.title",
    descKey: "settings.cards.dimF2p.desc",
    keywords: ["f2p", "free to play", "gratuit", "attenuer", "atténuer", "dim"],
  },
  {
    id: "catalog.dimUnavailable",
    section: "catalog",
    titleKey: "settings.cards.dimUnavailable.title",
    descKey: "settings.cards.dimUnavailable.desc",
    keywords: ["indisponible", "unavailable", "source", "dim", "atténuer"],
  },
  {
    id: "catalog.deprioritizeF2p",
    section: "catalog",
    titleKey: "settings.cards.deprioritizeF2p.title",
    descKey: "settings.cards.deprioritizeF2p.desc",
    keywords: ["f2p", "free to play", "tri", "sort", "bas", "deprioritize"],
  },
  {
    id: "catalog.hideF2pTrending",
    section: "catalog",
    titleKey: "settings.cards.hideF2pTrending.title",
    descKey: "settings.cards.hideF2pTrending.desc",
    keywords: ["f2p", "trending", "tendances", "accueil", "home", "masquer", "hide"],
  },
  // Gaming - Overlay FPS
  {
    id: "overlay.enable",
    section: "overlay",
    titleKey: "settings.overlay.enable.title",
    descKey: "settings.overlay.enable.desc",
    keywords: ["fps", "overlay", "compteur", "presentmon", "etw", "hud", "jeu", "game"],
  },
  {
    id: "overlay.scope",
    section: "overlay",
    titleKey: "settings.overlay.scope.title",
    keywords: ["fps", "portee", "portée", "scope", "detection", "détection", "tous les jeux"],
  },
  {
    id: "overlay.appearance",
    section: "overlay",
    titleKey: "settings.overlay.mode.title",
    keywords: ["fps", "position", "coin", "corner", "couleur", "color", "taille", "font", "opacite", "opacité", "raccourci", "hotkey"],
  },
  // Services - Engine
  {
    id: "engine.downloadDir",
    section: "engine",
    titleKey: "settings.engine.downloadDir",
    keywords: ["dossier", "folder", "path", "chemin", "telechargement", "téléchargement", "download", "disque"],
  },
  {
    id: "engine.connections",
    section: "engine",
    titleKey: "settings.engine.connections",
    keywords: ["aria2", "connexions", "connections", "threads", "parallèle"],
  },
  {
    id: "engine.speedLimit",
    section: "engine",
    titleKey: "settings.engine.speedLimit",
    keywords: ["vitesse", "speed", "limite", "limit", "bande passante", "bandwidth", "mo/s", "mb/s"],
  },
  {
    id: "engine.autoExtract",
    section: "engine",
    titleKey: "settings.engine.autoExtract.title",
    descKey: "settings.engine.autoExtract.desc",
    keywords: ["extraire", "extract", "archive", "zip", "rar", "7z"],
  },
  {
    id: "engine.deleteArchive",
    section: "engine",
    titleKey: "settings.engine.deleteArchive.title",
    descKey: "settings.engine.deleteArchive.desc",
    keywords: ["supprimer", "delete", "archive", "espace", "disque", "cleanup"],
  },
  {
    id: "engine.minimizeToTray",
    section: "engine",
    titleKey: "settings.engine.minimizeToTray.title",
    descKey: "settings.engine.minimizeToTray.desc",
    keywords: ["tray", "barre des taches", "barre des tâches", "arrière-plan", "background", "minimiser"],
  },
  // Services - Debrid
  {
    id: "debrid.accounts",
    section: "debrid",
    titleKey: "settings.section.debrid",
    descKey: "settings.section.debridDesc",
    keywords: ["debrid", "débrideur", "real-debrid", "alldebrid", "torbox", "premiumize", "api", "clé", "key"],
  },
  // Services - Cloud Saves
  {
    id: "cloud.saves",
    section: "cloud",
    titleKey: "settings.section.cloud",
    descKey: "settings.section.cloudDesc",
    keywords: ["cloud", "save", "sauvegarde", "sync", "rclone", "ludusavi", "drive", "dropbox", "onedrive", "s3", "webdav", "mega", "pcloud"],
  },
  // Services - Artworks (SteamGridDB)
  {
    id: "artworks.sgdb",
    section: "artworks",
    titleKey: "sgdb.title",
    descKey: "sgdb.desc",
    keywords: ["steamgriddb", "sgdb", "artwork", "jaquette", "cover", "poster", "bannière", "hero", "api", "animé", "animated"],
  },
  // System - Updates
  {
    id: "updates.check",
    section: "updates",
    titleKey: "update.title",
    descKey: "update.autoCheck.desc",
    keywords: ["update", "mise a jour", "mise à jour", "version", "release", "github", "installer"],
  },
  // System - Logs
  {
    id: "logs.viewer",
    section: "logs",
    titleKey: "settings.section.logs",
    descKey: "settings.section.logsDesc",
    keywords: ["logs", "journaux", "diagnostic", "debug", "erreur", "error", "console", "export"],
  },
];

export function getSectionDef(id: SettingsSectionId): SettingsSectionDef {
  return SETTINGS_SECTIONS.find((s) => s.id === id) ?? SETTINGS_SECTIONS[0];
}
