import type { Game } from "@/types/gmcl";
import { useUiStore } from "@/stores/useUiStore";
import {
  isTauri,
  netFetchSteamSearch,
  netFetchSteamSpy,
  netFetchSteamStore,
  netFetchSteamWebApi,
} from "@/services/tauriBridge";
import { resolveSgdbArtworkForTitle } from "@/services/sgdbApi";

function makeAbortError(): Error {
  const err = new Error("Aborted");
  err.name = "AbortError";
  return err;
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /\b(429|403)\b|too many requests|rate.?limit/i.test(msg);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(makeAbortError());
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(makeAbortError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

let steamStoreRateLimitedUntil = 0;
const inFlightSteamStore = new Map<string, Promise<unknown | null>>();
const inFlightSteamSearch = new Map<string, Promise<unknown | null>>();

/**
 * Logiciels / utilitaires / SDKs Steam non-jeux qui reçoivent des tags de jeux
 * communautaires (ex. Wallpaper Engine, Crosshair X, Soundpad) et polluent SteamSpy.
 */
const NON_GAME_STEAM_APP_IDS: ReadonlySet<number> = new Set([
  1007, // Steamworks Common Redistributables
  223850, // 3DMark
  243730, // Source SDK Base 2013 Singleplayer
  243750, // Source SDK Base 2013 Multiplayer
  250820, // SteamVR
  353370, // Steam Controller
  353380, // Steam Link
  365670, // Blender
  388080, // Borderless Gaming
  404790, // Borderless Gaming (alt)
  431730, // Aseprite
  431960, // Wallpaper Engine
  496100, // Virtual Desktop
  616720, // Live2DViewerEX
  629520, // Soundpad
  993090, // Lossless Scaling
  1009850, // OVR Toolkit
  1059530, // Valve Index
  1059550, // Valve Index Headset
  1059570, // Valve Index Controllers
  1059590, // Valve Index Base Station
  1070560, // Steam Linux Runtime
  1159420, // FaceRig
  1178490, // XSOverlay
  1281930, // tModLoader
  1326190, // VTube Studio
  1364390, // Animaze
  1366800, // Crosshair X
  1493710, // Proton Experimental
  1675200, // Steam Deck
  1844380, // Crosshair V2
  1905180, // OBS Studio
  2346660, // DFHack - Dwarf Fortress Modding Engine
  4165890, // Steam Frame
  4165910, // Steam Machine
]);

const NON_GAME_HARDWARE_RE =
  /^(?:steam\s+(?:deck|machine|frame|controller|link)|valve\s+index|htc\s+vive)\b/i;

const NON_GAME_CONTENT_RE =
  /\b(?:original\s+soundtrack|soundtrack|ost|art\s*book|artbook|dedicated\s+server|playtest|mod\s+tools?|benchmark|sdk)\b|(?:^|[\s\-–—:(])demo(?:$|[\s\-–—:)])/i;

function isNonGameSteamItem(appId: number, name?: string): boolean {
  if (NON_GAME_STEAM_APP_IDS.has(appId)) return true;
  const trimmed = name?.trim() ?? "";
  if (!trimmed) return true;
  return NON_GAME_HARDWARE_RE.test(trimmed) || NON_GAME_CONTENT_RE.test(trimmed);
}

async function fetchSteamStoreSearchJson<T>(
  queryString: string,
  signal?: AbortSignal,
  options?: { retries?: number }
): Promise<T | null> {
  if (signal?.aborted) throw makeAbortError();

  const existing = inFlightSteamSearch.get(queryString);
  if (existing) {
    const result = (await existing) as T | null;
    if (signal?.aborted) throw makeAbortError();
    return result;
  }

  const maxRetries = options?.retries ?? 1;
  const run = (async (): Promise<T | null> => {
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        if (isTauri()) {
          const raw = await netFetchSteamSearch(queryString);
          return JSON.parse(raw) as T;
        }
        const res = await fetch(`/api/steam-search?${queryString}`, { signal });
        if (res.status === 429 || res.status === 403) {
          steamStoreRateLimitedUntil = Date.now() + 60_000;
          return null;
        }
        if (res.status >= 500 && attempt < maxRetries) {
          await sleep(600 * (attempt + 1), signal);
          continue;
        }
        if (!res.ok) return null;
        return (await res.json()) as T;
      } catch (err) {
        if ((err as Error)?.name === "AbortError") throw err;
        if (isRateLimitError(err)) {
          steamStoreRateLimitedUntil = Date.now() + 60_000;
          return null;
        }
        if (attempt < maxRetries) {
          await sleep(600 * (attempt + 1), signal);
          continue;
        }
        throw err;
      }
    }
    return null;
  })();

  inFlightSteamSearch.set(queryString, run);
  try {
    const result = await run;
    if (signal?.aborted) throw makeAbortError();
    return result;
  } finally {
    inFlightSteamSearch.delete(queryString);
  }
}

async function fetchSteamStoreJson<T>(
  pathAndQuery: string,
  signal?: AbortSignal,
  options?: { allowDuringCooldown?: boolean; retries?: number }
): Promise<T | null> {
  if (signal?.aborted) throw makeAbortError();
  const allowDuringCooldown = options?.allowDuringCooldown ?? true;
  if (!allowDuringCooldown && Date.now() < steamStoreRateLimitedUntil) {
    return null;
  }

  const existing = inFlightSteamStore.get(pathAndQuery);
  if (existing) {
    const result = (await existing) as T | null;
    if (signal?.aborted) throw makeAbortError();
    return result;
  }

  const maxRetries = options?.retries ?? 1;
  const run = (async (): Promise<T | null> => {
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        if (isTauri()) {
          const raw = await netFetchSteamStore(pathAndQuery);
          return JSON.parse(raw) as T;
        }
        const res = await fetch(`/api/steam-store/${pathAndQuery}`, { signal });
        if (res.status === 429 || res.status === 403) {
          steamStoreRateLimitedUntil = Date.now() + 60_000;
          return null;
        }
        if (res.status >= 500 && attempt < maxRetries) {
          await sleep(600 * (attempt + 1), signal);
          continue;
        }
        if (!res.ok) return null;
        return (await res.json()) as T;
      } catch (err) {
        if ((err as Error)?.name === "AbortError") throw err;
        if (isRateLimitError(err)) {
          steamStoreRateLimitedUntil = Date.now() + 60_000;
          return null;
        }
        if (attempt < maxRetries) {
          await sleep(600 * (attempt + 1), signal);
          continue;
        }
        throw err;
      }
    }
    return null;
  })();

  inFlightSteamStore.set(pathAndQuery, run);
  try {
    const result = await run;
    if (signal?.aborted) throw makeAbortError();
    return result;
  } finally {
    inFlightSteamStore.delete(pathAndQuery);
  }
}

let steamWebApiRateLimitedUntil = 0;
const inFlightSteamWebApi = new Map<string, Promise<unknown | null>>();

async function fetchSteamWebApiJson<T>(
  pathAndQuery: string,
  signal?: AbortSignal,
  options?: { retries?: number }
): Promise<T | null> {
  if (signal?.aborted) throw makeAbortError();
  if (Date.now() < steamWebApiRateLimitedUntil) {
    return null;
  }

  const existing = inFlightSteamWebApi.get(pathAndQuery);
  if (existing) {
    const result = (await existing) as T | null;
    if (signal?.aborted) throw makeAbortError();
    return result;
  }

  const maxRetries = options?.retries ?? 1;
  const run = (async (): Promise<T | null> => {
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        if (isTauri()) {
          const raw = await netFetchSteamWebApi(pathAndQuery);
          return JSON.parse(raw) as T;
        }
        const res = await fetch(`/api/steam-web/${pathAndQuery}`, { signal });
        if (res.status === 429 || res.status === 403) {
          steamWebApiRateLimitedUntil = Date.now() + 60_000;
          return null;
        }
        if (res.status >= 500 && attempt < maxRetries) {
          await sleep(600 * (attempt + 1), signal);
          continue;
        }
        if (!res.ok) return null;
        return (await res.json()) as T;
      } catch (err) {
        if ((err as Error)?.name === "AbortError") throw err;
        if (isRateLimitError(err)) {
          steamWebApiRateLimitedUntil = Date.now() + 60_000;
          return null;
        }
        if (attempt < maxRetries) {
          await sleep(600 * (attempt + 1), signal);
          continue;
        }
        return null;
      }
    }
    return null;
  })();

  inFlightSteamWebApi.set(pathAndQuery, run);
  try {
    const result = await run;
    if (signal?.aborted) throw makeAbortError();
    return result;
  } finally {
    inFlightSteamWebApi.delete(pathAndQuery);
  }
}

let steamSpyQueueTail: Promise<void> = Promise.resolve();
let lastSteamSpyRequestAt = 0;
const STEAMSPY_MIN_INTERVAL_MS = 350;

function scheduleSteamSpySlot(signal?: AbortSignal): Promise<void> {
  const next = steamSpyQueueTail.then(async () => {
    const wait = lastSteamSpyRequestAt + STEAMSPY_MIN_INTERVAL_MS - Date.now();
    if (wait > 0) {
      await sleep(wait, signal).catch(() => {});
    }
    lastSteamSpyRequestAt = Date.now();
  });
  steamSpyQueueTail = next.catch(() => {});
  return next;
}

async function fetchSteamSpyJson<T>(
  queryString: string,
  signal?: AbortSignal
): Promise<T> {
  if (signal?.aborted) throw makeAbortError();

  const maxRetries = 1;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    await scheduleSteamSpySlot(signal);
    if (signal?.aborted) throw makeAbortError();

    try {
      if (isTauri()) {
        const raw = await netFetchSteamSpy(queryString);
        if (signal?.aborted) throw makeAbortError();
        return JSON.parse(raw) as T;
      }
      const res = await fetch(`/api/steamspy?${queryString}`, { signal });
      if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
        await sleep(1100 * (attempt + 1), signal);
        continue;
      }
      if (!res.ok) {
        throw new Error(`Catalogue SteamSpy indisponible (${res.status})`);
      }
      return (await res.json()) as T;
    } catch (err) {
      if ((err as Error)?.name === "AbortError") throw err;
      if (attempt < maxRetries) {
        await sleep(1100 * (attempt + 1), signal);
        continue;
      }
      throw err;
    }
  }
  throw new Error("Catalogue SteamSpy indisponible");
}

function getSteamLang(): string {
  return useUiStore.getState().locale === "fr" ? "french" : "english";
}

function getSteamCc(): string {
  return useUiStore.getState().locale === "fr" ? "FR" : "US";
}

export type CatalogSort = "popular" | "trending" | "top_rated" | "recent";

export interface CatalogCategory {
  id: string;
  label: string;
  kind: "genre" | "tag";
  apiValue: string;
  steamTagId: number;
}

export interface CatalogQueryParams {
  query?: string;
  sort?: CatalogSort;
  categoryId?: string | null;
  limit?: number;
  offset?: number;
  hideFreeToPlay?: boolean;
  deprioritizeFreeToPlay?: boolean;
  signal?: AbortSignal;
}

export interface CatalogQueryResult {
  games: Game[];
  hasMore: boolean;
  total: number;
}

export const CATALOG_CATEGORIES: CatalogCategory[] = [
  { id: "action", label: "Action", kind: "genre", apiValue: "Action", steamTagId: 19 },
  { id: "rpg", label: "RPG", kind: "genre", apiValue: "RPG", steamTagId: 122 },
  { id: "adventure", label: "Aventure", kind: "genre", apiValue: "Adventure", steamTagId: 21 },
  { id: "indie", label: "Indie", kind: "genre", apiValue: "Indie", steamTagId: 492 },
  { id: "strategy", label: "Stratégie", kind: "genre", apiValue: "Strategy", steamTagId: 9 },
  { id: "simulation", label: "Simulation", kind: "genre", apiValue: "Simulation", steamTagId: 599 },
  { id: "shooter", label: "Shooter", kind: "tag", apiValue: "Shooter", steamTagId: 1774 },
  { id: "open-world", label: "Monde ouvert", kind: "tag", apiValue: "Open World", steamTagId: 1695 },
  { id: "survival", label: "Survie", kind: "tag", apiValue: "Survival", steamTagId: 1662 },
  { id: "horror", label: "Horreur", kind: "tag", apiValue: "Horror", steamTagId: 1667 },
  { id: "roguelike", label: "Roguelike", kind: "tag", apiValue: "Roguelike", steamTagId: 1716 },
  { id: "souls-like", label: "Souls-like", kind: "tag", apiValue: "Souls-like", steamTagId: 29482 },
  { id: "coop", label: "Co-op", kind: "tag", apiValue: "Co-op", steamTagId: 1685 },
  { id: "platformer", label: "Plateforme", kind: "tag", apiValue: "Platformer", steamTagId: 1625 },
  { id: "fighting", label: "Combat", kind: "tag", apiValue: "Fighting", steamTagId: 1743 },
  { id: "racing", label: "Course", kind: "genre", apiValue: "Racing", steamTagId: 699 },
  { id: "sports", label: "Sport", kind: "genre", apiValue: "Sports", steamTagId: 701 },
  { id: "puzzle", label: "Puzzle", kind: "tag", apiValue: "Puzzle", steamTagId: 1664 },
];

interface ExternalCatalogEntry {
  game: Game;
  aliases: string[];
  categoryIds: string[];
  ccu: number;
  totalVotes: number;
  rating: number;
  ownersScore: number;
}

const ROCKSTAR_VI_MEDIA = "https://www.rockstargames.com/VI/_next/static/media";

const gtaViShot = (id: number, file: string) => {
  const url = `${ROCKSTAR_VI_MEDIA}/${file}`;
  return {
    id,
    thumbnailUrl: url,
    fullUrl: url,
  };
};

const EXTERNAL_FREE_CATALOG_ENTRIES: ExternalCatalogEntry[] = [
  // Rockstar Games
  {
    game: {
      id: "rockstar-gta-vi",
      steamAppId: 0,
      source: "rockstar",
      title: "Grand Theft Auto VI",
      developer: "Rockstar Games",
      releaseYear: 2026,
      rating: 97,
      genres: ["Action", "Monde ouvert", "Aventure"],
      description:
        "Grand Theft Auto VI vous plonge dans l'État de Leonida, berceau des rues baignées de néons de Vice City et au-delà, dans l'évolution la plus vaste et la plus immersive de la saga Grand Theft Auto. Jason et Lucia ont toujours su que la chance n'était pas de leur côté, mais lorsqu'un coup facile tourne mal, ils se retrouvent au cœur d'une conspiration criminelle à travers tout l'État et doivent plus que jamais compter l'un sur l'autre pour survivre.",
      coverUrl: `${ROCKSTAR_VI_MEDIA}/trailer-1.06b6paykx247w.jpg`,
      heroUrl: `${ROCKSTAR_VI_MEDIA}/poster_full.0az_iud2g3y4j.jpg`,
      logoUrl: `${ROCKSTAR_VI_MEDIA}/vi.0hxa9~pf214xe.png`,
      iconUrl: `${ROCKSTAR_VI_MEDIA}/vi.0hxa9~pf214xe.png`,
      screenshots: [
        gtaViShot(6001, "poster_full.0az_iud2g3y4j.jpg"),
        gtaViShot(6002, "desktop.0iky3x6.hl8fo.jpg"),
        gtaViShot(6003, "launch-trailer.0.fbrrtu5j-9_.jpg"),
        gtaViShot(6004, "an-extended-look.0zw.9~1j0ne~4.jpg"),
        gtaViShot(6005, "screenshotsDesktop.0q9.0q677hl7h.jpg"),
        gtaViShot(6006, "mediaDesktop.11iioep6d3wsf.jpg"),
        gtaViShot(6007, "onlyInLeonidaDesktop.15y2n40f3axwo.jpg"),
        gtaViShot(6008, "759127o57o8148.10o2xx0.4~r9c.jpg"),
        gtaViShot(6009, "178ok8411a55o5.0bzs42.6~szfb.jpg"),
      ],
      movies: [
        {
          id: 6102,
          name: "Grand Theft Auto VI — Trailer 2",
          thumbnailUrl: "https://videos-rockstargames-com.akamaized.net/v4/cpys7u21/art/global.jpg",
          youtubeId: "VQRLujxTm3c",
          highlight: true,
        },
        {
          id: 6101,
          name: "Grand Theft Auto VI — Trailer 1",
          thumbnailUrl: "https://videos-rockstargames-com.akamaized.net/v4/rkoCtr1r/art/global.jpg",
          youtubeId: "QdBZY2fkU-0",
          highlight: true,
        },
      ],
      installed: false,
      favorite: false,
      isFree: false,
      storeUrl: "https://www.rockstargames.com/VI",
      playtimeMinutes: 0,
      weeklyActivity: [],
      releases: [],
    },
    aliases: [
      "grand theft auto vi",
      "grand theft auto 6",
      "gta 6",
      "gta6",
      "gta vi",
      "gtavi",
      "vice city",
      "leonida",
      "rockstar",
    ],
    categoryIds: ["action", "adventure", "open-world", "shooter", "racing"],
    ccu: 950000,
    totalVotes: 600000,
    rating: 97,
    ownersScore: 120000000,
  },
  // Riot Games (Free-to-Play)
  {
    game: {
      id: "riot-valorant",
      steamAppId: 0,
      source: "riot",
      title: "VALORANT",
      developer: "Riot Games",
      releaseYear: 2020,
      rating: 86,
      genres: ["Shooter", "Action", "Free to Play"],
      description:
        "FPS tactique compétitif en 5v5 de Riot Games mêlant précision de tir et compétences d'agents uniques.",
      coverUrl: "https://static-cdn.jtvnw.net/ttv-boxart/516575-600x800.jpg",
      heroUrl: "https://cmsassets.rgpub.io/sanity/images/dsfx7636/news_live/9167b57d3c081d04e75abe28387d87a27bb83953-3440x1020.jpg",
      installed: false,
      favorite: false,
      isFree: true,
      storeUrl: "https://playvalorant.com/fr-fr/download/",
      playtimeMinutes: 0,
      weeklyActivity: [],
      releases: [],
    },
    aliases: ["valorant", "valo", "riot", "fps"],
    categoryIds: ["shooter", "action", "coop"],
    ccu: 420000,
    totalVotes: 250000,
    rating: 86,
    ownersScore: 50000000,
  },
  {
    game: {
      id: "riot-league-of-legends",
      steamAppId: 0,
      source: "riot",
      title: "League of Legends",
      developer: "Riot Games",
      releaseYear: 2009,
      rating: 88,
      genres: ["Stratégie", "Action", "Free to Play"],
      description:
        "MOBA emblématique en 5v5 de Riot Games avec plus de 160 champions à maîtriser sur la Faille de l'invocateur.",
      coverUrl: "https://static-cdn.jtvnw.net/ttv-boxart/21779-600x800.jpg",
      heroUrl: "https://cmsassets.rgpub.io/sanity/images/dsfx7636/content_organization_live/bdc123b2cae1ff76fea465b287240cab8f3208a7-1200x630.jpg",
      installed: false,
      favorite: false,
      isFree: true,
      storeUrl: "https://signup.leagueoflegends.com/fr-fr/signup/redownload",
      playtimeMinutes: 0,
      weeklyActivity: [],
      releases: [],
    },
    aliases: ["league of legends", "lol", "league", "riot", "moba"],
    categoryIds: ["strategy", "action", "coop"],
    ccu: 650000,
    totalVotes: 400000,
    rating: 88,
    ownersScore: 100000000,
  },
  {
    game: {
      id: "riot-teamfight-tactics",
      steamAppId: 0,
      source: "riot",
      title: "Teamfight Tactics",
      developer: "Riot Games",
      releaseYear: 2019,
      rating: 85,
      genres: ["Stratégie", "Free to Play"],
      description:
        "Auto-battler stratégique à 8 joueurs dans l'univers de League of Legends.",
      coverUrl: "https://static-cdn.jtvnw.net/ttv-boxart/513143-600x800.jpg",
      heroUrl: "https://cmsassets.rgpub.io/sanity/images/dsfx7636/news_live/d63adacd93e313c1e61bbeb2eb37d8c4ca85848d-1920x1080.jpg",
      installed: false,
      favorite: false,
      isFree: true,
      storeUrl: "https://teamfighttactics.leagueoflegends.com/fr-fr/",
      playtimeMinutes: 0,
      weeklyActivity: [],
      releases: [],
    },
    aliases: ["teamfight tactics", "tft", "riot", "autobattler"],
    categoryIds: ["strategy"],
    ccu: 180000,
    totalVotes: 120000,
    rating: 85,
    ownersScore: 30000000,
  },
  {
    game: {
      id: "riot-legends-of-runeterra",
      steamAppId: 0,
      source: "riot",
      title: "Legends of Runeterra",
      developer: "Riot Games",
      releaseYear: 2020,
      rating: 87,
      genres: ["Stratégie", "Free to Play"],
      description:
        "Jeu de cartes stratégique free-to-play dans l'univers de Runeterra.",
      coverUrl: "https://static-cdn.jtvnw.net/ttv-boxart/514790-600x800.jpg",
      heroUrl: "https://playruneterra.com/assets/ccc9b55ec5fec88d1a616e7dec4795282a3aba52/static/image/share-image.jpg",
      installed: false,
      favorite: false,
      isFree: true,
      storeUrl: "https://playruneterra.com/fr-fr/",
      playtimeMinutes: 0,
      weeklyActivity: [],
      releases: [],
    },
    aliases: ["legends of runeterra", "lor", "runeterra", "riot"],
    categoryIds: ["strategy"],
    ccu: 25000,
    totalVotes: 60000,
    rating: 87,
    ownersScore: 10000000,
  },
  {
    game: {
      id: "riot-2xko",
      steamAppId: 0,
      source: "riot",
      title: "2XKO",
      developer: "Riot Games",
      releaseYear: 2025,
      rating: 84,
      genres: ["Combat", "Action", "Free to Play"],
      description:
        "Jeu de combat en 2v2 tag-team free-to-play avec les champions de League of Legends.",
      coverUrl: "https://static-cdn.jtvnw.net/ttv-boxart/774680424-600x800.jpg",
      heroUrl: "https://cmsassets.rgpub.io/sanity/images/dsfx7636/news_live/0d8da14d9cc0c69376e8fb42cc6344276bf937ad-1200x600.jpg",
      installed: false,
      favorite: false,
      isFree: true,
      storeUrl: "https://2xko.riotgames.com/fr-fr/",
      playtimeMinutes: 0,
      weeklyActivity: [],
      releases: [],
    },
    aliases: ["2xko", "project l", "riot", "fighting"],
    categoryIds: ["fighting", "action", "coop"],
    ccu: 45000,
    totalVotes: 30000,
    rating: 84,
    ownersScore: 5000000,
  },
  // Epic Games Store (Free-to-Play hors Steam)
  {
    game: {
      id: "epic-fortnite",
      steamAppId: 0,
      source: "epic",
      title: "Fortnite",
      developer: "Epic Games",
      releaseYear: 2017,
      rating: 85,
      genres: ["Shooter", "Action", "Free to Play"],
      description:
        "Battle Royale, Zéro Construction, LEGO Fortnite, Rocket Racing et modes créatifs par Epic Games.",
      coverUrl: "https://static-cdn.jtvnw.net/ttv-boxart/33214-600x800.jpg",
      heroUrl: "https://cdn-live.prm.ol.epicgames.com/prod/20e7db2fc24a49e09079d42083dd7357.jpeg?width=1920&height=1080&aspect=fill",
      installed: false,
      favorite: false,
      isFree: true,
      storeUrl: "https://store.epicgames.com/fr/p/fortnite",
      playtimeMinutes: 0,
      weeklyActivity: [],
      releases: [],
    },
    aliases: ["fortnite", "fn", "epic", "battle royale"],
    categoryIds: ["shooter", "action", "coop", "survival"],
    ccu: 580000,
    totalVotes: 350000,
    rating: 85,
    ownersScore: 100000000,
  },
  {
    game: {
      id: "epic-rocket-league",
      steamAppId: 0,
      source: "epic",
      title: "Rocket League",
      developer: "Psyonix",
      releaseYear: 2015,
      rating: 89,
      genres: ["Sport", "Course", "Free to Play"],
      description:
        "Mélange explosif de football arcade et de voitures propulsées par fusée, disponible sur Epic Games Store.",
      coverUrl: "https://static-cdn.jtvnw.net/ttv-boxart/30921-600x800.jpg",
      heroUrl: "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/252950/library_hero.jpg",
      installed: false,
      favorite: false,
      isFree: true,
      storeUrl: "https://store.epicgames.com/fr/p/rocket-league",
      playtimeMinutes: 0,
      weeklyActivity: [],
      releases: [],
    },
    aliases: ["rocket league", "rl", "epic", "psyonix"],
    categoryIds: ["sports", "racing", "coop"],
    ccu: 260000,
    totalVotes: 310000,
    rating: 89,
    ownersScore: 60000000,
  },
  {
    game: {
      id: "epic-fall-guys",
      steamAppId: 0,
      source: "epic",
      title: "Fall Guys",
      developer: "Mediatonic",
      releaseYear: 2020,
      rating: 82,
      genres: ["Plateforme", "Action", "Free to Play"],
      description:
        "Party-game multijoueur déjanté rempli de parcours d'obstacles absurdes, gratuit sur Epic Games Store.",
      coverUrl: "https://static-cdn.jtvnw.net/ttv-boxart/512980-600x800.jpg",
      heroUrl: "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1097150/library_hero.jpg",
      installed: false,
      favorite: false,
      isFree: true,
      storeUrl: "https://store.epicgames.com/fr/p/fall-guys",
      playtimeMinutes: 0,
      weeklyActivity: [],
      releases: [],
    },
    aliases: ["fall guys", "fallguys", "epic", "mediatonic"],
    categoryIds: ["platformer", "action", "coop"],
    ccu: 95000,
    totalVotes: 160000,
    rating: 82,
    ownersScore: 40000000,
  },
  {
    game: {
      id: "epic-genshin-impact",
      steamAppId: 0,
      source: "epic",
      title: "Genshin Impact",
      developer: "HoYoverse",
      releaseYear: 2020,
      rating: 86,
      genres: ["RPG", "Monde ouvert", "Free to Play"],
      description:
        "Action-RPG en monde ouvert dans le vaste monde fantastique de Teyvat, disponible sur Epic Games Store.",
      coverUrl: "https://static-cdn.jtvnw.net/ttv-boxart/513181-600x800.jpg",
      heroUrl: "https://upload-static.hoyoverse.com/hk4e/upload/fb/common.jpg",
      installed: false,
      favorite: false,
      isFree: true,
      storeUrl: "https://store.epicgames.com/fr/p/genshin-impact",
      playtimeMinutes: 0,
      weeklyActivity: [],
      releases: [],
    },
    aliases: ["genshin impact", "genshin", "hoyoverse", "epic"],
    categoryIds: ["rpg", "open-world", "adventure", "action"],
    ccu: 290000,
    totalVotes: 210000,
    rating: 86,
    ownersScore: 50000000,
  },
  {
    game: {
      id: "epic-honkai-star-rail",
      steamAppId: 0,
      source: "epic",
      title: "Honkai: Star Rail",
      developer: "HoYoverse",
      releaseYear: 2023,
      rating: 87,
      genres: ["RPG", "Stratégie", "Free to Play"],
      description:
        "RPG spatial au tour par tour de HoYoverse à bord de l'Astral Express, gratuit sur Epic Games Store.",
      coverUrl: "https://static-cdn.jtvnw.net/ttv-boxart/213930085_IGDB-600x800.jpg",
      heroUrl: "https://fastcdn.hoyoverse.com/mi18n/hkrpg_global/m20261207hy2iaujbpc/upload/cec74aa8cbc345eed262a4a007a3c305_8204254255613053603.jpg",
      installed: false,
      favorite: false,
      isFree: true,
      storeUrl: "https://store.epicgames.com/fr/p/honkai-star-rail",
      playtimeMinutes: 0,
      weeklyActivity: [],
      releases: [],
    },
    aliases: ["honkai star rail", "hsr", "honkai", "hoyoverse", "epic"],
    categoryIds: ["rpg", "strategy", "adventure"],
    ccu: 145000,
    totalVotes: 110000,
    rating: 87,
    ownersScore: 25000000,
  },
  {
    game: {
      id: "epic-zenless-zone-zero",
      steamAppId: 0,
      source: "epic",
      title: "Zenless Zone Zero",
      developer: "HoYoverse",
      releaseYear: 2024,
      rating: 85,
      genres: ["Action", "RPG", "Free to Play"],
      description:
        "Action-RPG urbain nerveux signé HoYoverse dans la métropole post-apocalyptique de Nouvelle-Eridu.",
      coverUrl: "https://static-cdn.jtvnw.net/ttv-boxart/456845141_IGDB-600x800.jpg",
      heroUrl: "https://fastcdn.hoyoverse.com/mi18n/nap_global/m20261104hy3hysf0g0/upload/c4a16c589c35ab9f839a33a5324c07a2_4877279291336495937.jpg",
      installed: false,
      favorite: false,
      isFree: true,
      storeUrl: "https://store.epicgames.com/fr/p/zenless-zone-zero",
      playtimeMinutes: 0,
      weeklyActivity: [],
      releases: [],
    },
    aliases: ["zenless zone zero", "zzz", "zenless", "hoyoverse", "epic"],
    categoryIds: ["action", "rpg"],
    ccu: 110000,
    totalVotes: 85000,
    rating: 85,
    ownersScore: 20000000,
  },
];

function matchExternalCatalogGames(query: string): Game[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return EXTERNAL_FREE_CATALOG_ENTRIES.filter(
    (entry) =>
      entry.game.title.toLowerCase().includes(q) ||
      entry.aliases.some((alias) => alias.includes(q) || q.includes(alias))
  ).map((entry) => entry.game);
}

export function resolveGameHeroUrl(
  game: Pick<Game, "id" | "title" | "heroUrl">
): string {
  const current = game.heroUrl?.trim() ?? "";
  const isPortraitBoxart = /ttv-boxart\/.*-600x800\.jpg/i.test(current);
  const isStaleValorantBanner = current.includes(
    "a5cbe25377704841eabc1fda8d9a426b407db9ce-1920x1080.jpg"
  );
  if (current && !isPortraitBoxart && !isStaleValorantBanner) {
    return current;
  }

  const normalizedTitle = game.title.trim().toLowerCase();
  const match = EXTERNAL_FREE_CATALOG_ENTRIES.find(
    (entry) =>
      entry.game.id === game.id ||
      entry.game.title.toLowerCase() === normalizedTitle
  );

  return match?.game.heroUrl ?? current;
}

const STEAM_CDN = "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps";

// URLs d'images déjà connues (ex. header_image / large_capsule_image hashés renvoyés par featuredcategories)
const knownCoverFallbacks = new Map<number, string[]>();

function registerSteamCoverFallbacks(appId: number, ...urls: Array<string | undefined>): void {
  if (!appId) return;
  const list = knownCoverFallbacks.get(appId) ?? [];
  for (const raw of urls) {
    const url = raw?.trim().replace(/^http:\/\//i, "https://");
    if (url && !list.includes(url)) {
      list.push(url);
    }
  }
  if (list.length > 0) {
    knownCoverFallbacks.set(appId, list);
  }
}

export function steamCoverUrl(appId: number): string {
  return `${STEAM_CDN}/${appId}/library_600x900.jpg`;
}

export function getSteamCoverFallbacks(appId: number, primaryUrl?: string): string[] {
  const urls: string[] = [];
  if (primaryUrl) {
    // Remplace automatiquement _2x.jpg (120+ Ko, souvent lent/404) par la version standard 600x900 (38 Ko)
    const fastPrimary = primaryUrl.replace(/\/library_600x900_2x\.jpg$/i, "/library_600x900.jpg");
    urls.push(fastPrimary);
  }
  if (appId > 0) {
    const known = knownCoverFallbacks.get(appId) ?? [];
    const resolved = resolvedCoverCache.get(appId);
    const candidates = [
      `${STEAM_CDN}/${appId}/library_600x900.jpg`,
      ...(resolved ? [resolved] : []),
      ...known,
      `${STEAM_CDN}/${appId}/header.jpg`,
      `${STEAM_CDN}/${appId}/library_600x900_2x.jpg`,
    ];
    for (const c of candidates) {
      if (!urls.includes(c)) urls.push(c);
    }
  }
  return urls;
}

export function steamHeroUrl(appId: number): string {
  return `${STEAM_CDN}/${appId}/library_hero.jpg`;
}

export function steamLogoUrl(appId: number): string {
  return `${STEAM_CDN}/${appId}/logo.png`;
}

export function getSteamHeroFallbacks(
  game: Pick<Game, "id" | "title" | "steamAppId" | "heroUrl" | "coverUrl">
): string[] {
  const urls: string[] = [];
  const resolved = resolveGameHeroUrl(game);
  if (resolved) urls.push(resolved);
  if (game.steamAppId > 0) {
    const known = knownCoverFallbacks.get(game.steamAppId) ?? [];
    const resolvedCover = resolvedCoverCache.get(game.steamAppId);
    const candidates = [
      `${STEAM_CDN}/${game.steamAppId}/library_hero.jpg`,
      ...known,
      ...(resolvedCover ? [resolvedCover] : []),
      `${STEAM_CDN}/${game.steamAppId}/header.jpg`,
      `${STEAM_CDN}/${game.steamAppId}/capsule_616x353.jpg`,
    ];
    for (const c of candidates) {
      if (!urls.includes(c)) urls.push(c);
    }
  }
  if (game.coverUrl && !urls.includes(game.coverUrl)) {
    urls.push(game.coverUrl);
  }
  return urls;
}

interface SteamSpyRaw {
  appid: number;
  name: string;
  developer?: string;
  publisher?: string;
  positive?: number;
  negative?: number;
  ccu?: number;
  owners?: string;
  price?: string;
  initialprice?: string;
}

interface SteamStoreSearchItem {
  id: number;
  name: string;
  tiny_image?: string;
}

interface SteamFeaturedItem {
  id: number;
  type?: number;
  name: string;
  discounted?: boolean;
  final_price?: number;
  windows_available?: boolean;
  header_image?: string;
  large_capsule_image?: string;
  small_capsule_image?: string;
}

interface SteamStoreQueryItem {
  item_type?: number;
  type?: number;
  id?: number;
  appid?: number;
  visible?: boolean;
  name?: string;
  is_free?: boolean;
  reviews?: {
    summary_filtered?: {
      review_count?: number;
      percent_positive?: number;
    };
  };
  basic_info?: {
    short_description?: string;
    developers?: Array<{ name?: string }>;
    publishers?: Array<{ name?: string }>;
  };
  assets?: {
    asset_url_format?: string;
    library_capsule?: string;
    library_capsule_2x?: string;
    library_hero?: string;
    header?: string;
    main_capsule?: string;
    small_capsule?: string;
  };
  release?: {
    steam_release_date?: number;
    is_coming_soon?: boolean;
  };
}

interface SteamStoreQueryResponse {
  response?: {
    store_items?: SteamStoreQueryItem[];
  };
}

const STEAM_STORE_ASSETS_CDN = "https://shared.akamai.steamstatic.com/store_item_assets";

function buildSteamQueryAssetUrl(
  format?: string,
  filename?: string
): string | undefined {
  if (!format || !filename) return undefined;
  const path = format.replace("${FILENAME}", filename).replace(/^\/+/, "");
  return `${STEAM_STORE_ASSETS_CDN}/${path}`;
}

function mapSteamStoreQueryItem(
  item: SteamStoreQueryItem,
  categoryLabel?: string
): Game | null {
  const appId = item.appid ?? item.id ?? 0;
  const name = item.name?.trim() ?? "";
  if (!appId || !name || isNonGameSteamItem(appId, name)) return null;

  const fmt = item.assets?.asset_url_format;
  const libraryCapsule = buildSteamQueryAssetUrl(fmt, item.assets?.library_capsule);
  const headerImg = buildSteamQueryAssetUrl(fmt, item.assets?.header);
  const mainCapsule = buildSteamQueryAssetUrl(fmt, item.assets?.main_capsule);
  const smallCapsule = buildSteamQueryAssetUrl(fmt, item.assets?.small_capsule);
  const libraryHero = buildSteamQueryAssetUrl(fmt, item.assets?.library_hero);

  registerSteamCoverFallbacks(appId, libraryCapsule, headerImg, mainCapsule, smallCapsule);

  const releaseTs = item.release?.steam_release_date;
  const releaseYear =
    releaseTs && releaseTs > 0
      ? new Date(releaseTs * 1000).getFullYear()
      : new Date().getFullYear();

  const reviewCount = item.reviews?.summary_filtered?.review_count ?? 0;
  const pct = item.reviews?.summary_filtered?.percent_positive;
  const rating = reviewCount >= 10 && typeof pct === "number" ? pct : undefined;

  const developer =
    item.basic_info?.developers?.[0]?.name?.trim() ||
    item.basic_info?.publishers?.[0]?.name?.trim() ||
    "Studio PC";

  return {
    id: `steam-${appId}`,
    steamAppId: appId,
    source: "steam",
    title: name,
    developer,
    releaseYear,
    rating,
    genres: categoryLabel ? [categoryLabel] : [],
    description: item.basic_info?.short_description?.replace(/<[^>]+>/g, "").trim() || "",
    coverUrl: libraryCapsule || steamCoverUrl(appId),
    heroUrl: libraryHero || headerImg || mainCapsule || steamHeroUrl(appId),
    installed: false,
    favorite: false,
    isFree: item.is_free === true,
    playtimeMinutes: 0,
    weeklyActivity: [],
    releases: [],
  };
}

interface SteamSpyEntry {
  game: Game;
  ccu: number;
  totalVotes: number;
  rating: number;
  ownersScore: number;
}

function parseOwnersMin(owners?: string): number {
  if (!owners) return 0;
  const first = owners.split("..")[0]?.replace(/[^\d]/g, "");
  return first ? Number(first) : 0;
}

function computeRating(positive = 0, negative = 0): number | undefined {
  const total = positive + negative;
  if (total < 10) return undefined;
  return Math.round((positive / total) * 100);
}

function mapSteamSpyEntry(raw: SteamSpyRaw, categoryLabel?: string): SteamSpyEntry {
  const positive = raw.positive ?? 0;
  const negative = raw.negative ?? 0;
  const totalVotes = positive + negative;
  const rating = computeRating(positive, negative);
  const priceRaw = raw.price?.trim();
  const initialPriceRaw = raw.initialprice?.trim();
  const isFree =
    priceRaw !== undefined &&
    priceRaw !== "" &&
    Number(priceRaw) === 0 &&
    Number(initialPriceRaw || priceRaw) === 0;

  const game: Game = {
    id: `steam-${raw.appid}`,
    steamAppId: raw.appid,
    source: "steam",
    title: raw.name,
    developer: raw.developer?.trim() || raw.publisher?.trim() || "Studio PC",
    releaseYear: new Date().getFullYear(),
    rating,
    genres: categoryLabel ? [categoryLabel] : [],
    description: "",
    coverUrl: steamCoverUrl(raw.appid),
    heroUrl: steamHeroUrl(raw.appid),
    installed: false,
    favorite: false,
    isFree,
    playtimeMinutes: 0,
    weeklyActivity: [],
    releases: [],
  };

  return {
    game,
    ccu: raw.ccu ?? 0,
    totalVotes,
    rating: rating ?? 0,
    ownersScore: parseOwnersMin(raw.owners),
  };
}

function mapSteamBasicGame(
  appId: number,
  name: string,
  fallbackImg?: string,
  extraFallbackImgs?: Array<string | undefined>
): Game {
  registerSteamCoverFallbacks(appId, fallbackImg, ...(extraFallbackImgs ?? []));
  return {
    id: `steam-${appId}`,
    steamAppId: appId,
    source: "steam",
    title: name,
    developer: "Steam",
    releaseYear: new Date().getFullYear(),
    genres: [],
    description: "",
    coverUrl: steamCoverUrl(appId),
    heroUrl: fallbackImg || steamHeroUrl(appId),
    installed: false,
    favorite: false,
    playtimeMinutes: 0,
    weeklyActivity: [],
    releases: [],
  };
}

// Cache mémoire pour éviter les appels répétés lors du tri / pagination
const steamSpyCache = new Map<string, SteamSpyEntry[]>();
const steamSpyInFlight = new Map<string, Promise<SteamSpyEntry[]>>();
const recentCache = new Map<string, { games: Game[]; ts: number }>();
const RECENT_CACHE_TTL_MS = 15 * 60_000;
const searchCache = new Map<string, { games: Game[]; total: number; ts: number }>();
const SEARCH_CACHE_TTL_MS = 5 * 60_000;
const CATEGORY_CACHE_TTL_MS = 10 * 60_000;

interface SteamSearchResultsPayload {
  success?: number;
  results_html?: string;
  total_count?: number;
  start?: number;
}

interface ParsedSteamSearchEntry {
  game: Game;
  hasPrimaryTag: boolean;
  rating: number;
  reviewCount: number;
}

interface CategorySearchCacheEntry {
  primary: ParsedSteamSearchEntry[];
  secondary: ParsedSteamSearchEntry[];
  seenAppIds: Set<number>;
  nextStart: number;
  steamTotal: number;
  exhausted: boolean;
  ts: number;
}

const categorySearchCache = new Map<string, CategorySearchCacheEntry>();

function parseSteamSearchResultsHtml(
  html: string,
  categoryLabel?: string,
  requiredTagId?: number
): ParsedSteamSearchEntry[] {
  if (!html || typeof DOMParser === "undefined") return [];
  const doc = new DOMParser().parseFromString(html, "text/html");
  const rows = doc.querySelectorAll<HTMLAnchorElement>("a.search_result_row");
  const out: ParsedSteamSearchEntry[] = [];
  const fallbackYear = new Date().getFullYear();

  for (const row of rows) {
    const rawAppId = row.getAttribute("data-ds-appid")?.trim();
    if (!rawAppId || !/^\d+$/.test(rawAppId)) continue;
    const appId = Number(rawAppId);
    if (!Number.isFinite(appId) || appId <= 0 || NON_GAME_STEAM_APP_IDS.has(appId)) {
      continue;
    }

    const title = row.querySelector(".title")?.textContent?.trim();
    if (!title) continue;

    let hasPrimaryTag = true;
    if (requiredTagId !== undefined) {
      const rawTagIds = row.getAttribute("data-ds-tagids");
      if (rawTagIds) {
        try {
          const parsedTags = JSON.parse(rawTagIds) as unknown;
          hasPrimaryTag =
            Array.isArray(parsedTags) &&
            parsedTags.some((t) => Number(t) === requiredTagId);
        } catch {
          hasPrimaryTag = false;
        }
      } else {
        hasPrimaryTag = false;
      }
    }

    const releasedText = row.querySelector(".search_released")?.textContent?.trim() ?? "";
    const yearMatch = releasedText.match(/\b(19\d{2}|20\d{2})\b/);
    const releaseYear = yearMatch ? Number(yearMatch[1]) : fallbackYear;

    let rating: number | undefined;
    let reviewCount = 0;
    const reviewTooltip =
      row.querySelector(".search_review_summary")?.getAttribute("data-tooltip-html") ?? "";
    if (reviewTooltip) {
      const pctMatch = reviewTooltip.match(/(\d{1,3})\s*%/);
      if (pctMatch) {
        rating = Number(pctMatch[1]);
      }
      const countMatch = reviewTooltip.match(
        /(\d[\d\s,.\u00a0]*)\s+(?:user|évaluations|reviews|avis)/i
      );
      if (countMatch) {
        const digits = countMatch[1].replace(/[^\d]/g, "");
        if (digits) reviewCount = Number(digits);
      }
    }

    const priceContainer = row.querySelector(".search_price_discount_combined");
    const rawPriceFinal = priceContainer?.getAttribute("data-price-final")?.trim();
    const priceText =
      row.querySelector(".discount_final_price, .search_price")?.textContent?.trim() ?? "";
    const isFree =
      rawPriceFinal === "0" ||
      /^(free(\s+to\s+play)?|gratuit(\s+pour\s+jouer)?)$/i.test(priceText);

    const capsuleImg = row.querySelector<HTMLImageElement>(".search_capsule img")?.src;
    if (capsuleImg) {
      registerSteamCoverFallbacks(appId, capsuleImg);
    }

    const game: Game = {
      id: `steam-${appId}`,
      steamAppId: appId,
      source: "steam",
      title,
      developer: "Steam",
      releaseYear,
      rating,
      genres: categoryLabel ? [categoryLabel] : [],
      description: "",
      coverUrl: steamCoverUrl(appId),
      heroUrl: capsuleImg || steamHeroUrl(appId),
      installed: false,
      favorite: false,
      isFree,
      playtimeMinutes: 0,
      weeklyActivity: [],
      releases: [],
    };

    out.push({
      game,
      hasPrimaryTag,
      rating: rating ?? 0,
      reviewCount,
    });
  }

  return out;
}

function buildSteamCategoryQuery(
  tagId: number,
  sort: CatalogSort,
  start: number,
  count: number,
  lang: string,
  cc: string,
  extra?: { term?: string; forceReleasedDesc?: boolean }
): string {
  const params = new URLSearchParams();
  params.set("query", "");
  if (extra?.term) {
    params.set("term", extra.term);
  }
  params.set("start", String(start));
  params.set("count", String(count));
  params.set("dynamic_data", "");
  params.set("tags", String(tagId));
  // 998 = Jeux uniquement (exclut logiciels/utilitaires, DLC, soundtracks, outils)
  params.set("category1", "998");
  params.set("infinite", "1");
  params.set("l", lang);
  params.set("cc", cc);

  if (extra?.forceReleasedDesc) {
    params.set("sort_by", "Released_DESC");
  } else if (sort === "trending") {
    params.set("filter", "globaltopsellers");
  } else if (sort === "recent") {
    params.set("filter", "popularnew");
  } else {
    // popular & top_rated : pertinence/popularité Steam, puis tri par note côté client pour top_rated
    params.set("sort_by", "_ASC");
  }

  return params.toString();
}

async function fetchSteamCategoryGames(
  cat: CatalogCategory,
  sort: CatalogSort,
  minCount: number,
  signal?: AbortSignal
): Promise<{ games: Game[]; total: number; hasMoreRemote: boolean }> {
  const lang = getSteamLang();
  const cc = getSteamCc();
  const cacheKey = `${lang}:${cc}:${cat.id}:${sort}`;
  let entry = categorySearchCache.get(cacheKey);
  if (entry && Date.now() - entry.ts > CATEGORY_CACHE_TTL_MS) {
    categorySearchCache.delete(cacheKey);
    entry = undefined;
  }
  if (!entry) {
    entry = {
      primary: [],
      secondary: [],
      seenAppIds: new Set<number>(),
      nextStart: 0,
      steamTotal: 0,
      exhausted: false,
      ts: Date.now(),
    };
    categorySearchCache.set(cacheKey, entry);
  }

  const pageSize = sort === "top_rated" ? 100 : 50;
  const targetCount = sort === "top_rated" ? Math.max(minCount, 80) : minCount;
  let pagesFetched = 0;
  const maxPagesPerCall = 3;

  while (entry.primary.length < targetCount && !entry.exhausted && pagesFetched < maxPagesPerCall) {
    const qs = buildSteamCategoryQuery(
      cat.steamTagId,
      sort,
      entry.nextStart,
      pageSize,
      lang,
      cc
    );
    const payload = await fetchSteamStoreSearchJson<SteamSearchResultsPayload>(qs, signal);
    if (!payload || !payload.results_html) {
      if (entry.nextStart === 0 && sort === "recent") {
        // Fallback pour catégories rares sans "popularnew"
        const fallbackQs = buildSteamCategoryQuery(
          cat.steamTagId,
          sort,
          0,
          pageSize,
          lang,
          cc,
          { forceReleasedDesc: true }
        );
        const fallbackPayload = await fetchSteamStoreSearchJson<SteamSearchResultsPayload>(
          fallbackQs,
          signal
        );
        if (fallbackPayload?.results_html) {
          const parsed = parseSteamSearchResultsHtml(
            fallbackPayload.results_html,
            cat.label,
            cat.steamTagId
          );
          for (const item of parsed) {
            if (entry.seenAppIds.has(item.game.steamAppId)) continue;
            entry.seenAppIds.add(item.game.steamAppId);
            if (item.hasPrimaryTag) entry.primary.push(item);
            else entry.secondary.push(item);
          }
          entry.steamTotal = fallbackPayload.total_count ?? entry.primary.length;
          entry.nextStart += pageSize;
          entry.exhausted = entry.nextStart >= entry.steamTotal || parsed.length === 0;
          break;
        }
      }
      if (entry.primary.length === 0 && entry.secondary.length === 0) {
        throw new Error("Steam Store Search indisponible");
      }
      entry.exhausted = true;
      break;
    }

    const parsed = parseSteamSearchResultsHtml(
      payload.results_html,
      cat.label,
      cat.steamTagId
    );
    for (const item of parsed) {
      if (entry.seenAppIds.has(item.game.steamAppId)) continue;
      entry.seenAppIds.add(item.game.steamAppId);
      if (item.hasPrimaryTag) entry.primary.push(item);
      else entry.secondary.push(item);
    }

    entry.steamTotal = payload.total_count ?? entry.steamTotal;
    entry.nextStart += pageSize;
    pagesFetched++;

    if (
      parsed.length === 0 ||
      (entry.steamTotal > 0 && entry.nextStart >= entry.steamTotal) ||
      entry.nextStart >= 500
    ) {
      entry.exhausted = true;
    }
  }

  let orderedEntries = [...entry.primary];
  if (entry.exhausted && orderedEntries.length < 24 && entry.secondary.length > 0) {
    orderedEntries = [...orderedEntries, ...entry.secondary];
  }

  if (sort === "top_rated") {
    orderedEntries.sort((a, b) => {
      const aQualified = a.reviewCount >= 500 ? 1 : 0;
      const bQualified = b.reviewCount >= 500 ? 1 : 0;
      if (aQualified !== bQualified) return bQualified - aQualified;
      return b.rating - a.rating || b.reviewCount - a.reviewCount;
    });
  }

  return {
    games: orderedEntries.map((e) => e.game),
    total: entry.exhausted
      ? orderedEntries.length
      : Math.max(orderedEntries.length, entry.steamTotal),
    hasMoreRemote: !entry.exhausted,
  };
}

async function fetchSteamSpyList(
  cacheKey: string,
  queryString: string,
  categoryLabel?: string,
  signal?: AbortSignal
): Promise<SteamSpyEntry[]> {
  const cached = steamSpyCache.get(cacheKey);
  if (cached && cached.length > 0) return cached;

  const existing = steamSpyInFlight.get(cacheKey);
  if (existing) {
    const entries = await existing;
    if (signal?.aborted) throw makeAbortError();
    return entries;
  }

  const promise = (async () => {
    const data = await fetchSteamSpyJson<Record<string, SteamSpyRaw>>(queryString, signal);
    const entries = Object.values(data ?? {})
      .filter(
        (item) =>
          item &&
          item.appid &&
          item.name &&
          !isNonGameSteamItem(item.appid, item.name)
      )
      .map((item) => mapSteamSpyEntry(item, categoryLabel));

    if (entries.length > 0) {
      steamSpyCache.set(cacheKey, entries);
    }
    return entries;
  })();

  steamSpyInFlight.set(cacheKey, promise);
  try {
    const entries = await promise;
    if (signal?.aborted) throw makeAbortError();
    return entries;
  } finally {
    steamSpyInFlight.delete(cacheKey);
  }
}

const RECENT_WINDOW_PRIMARY_SEC = 180 * 86_400;
const RECENT_WINDOW_FALLBACK_SEC = 365 * 86_400;

async function fetchSteamRecent(
  signal?: AbortSignal,
  category?: CatalogCategory
): Promise<Game[]> {
  const lang = getSteamLang();
  const cc = getSteamCc();
  const cacheKey = `${lang}:${cc}:${category?.id ?? "all"}`;
  const cached = recentCache.get(cacheKey);
  if (cached && cached.games.length > 0 && Date.now() - cached.ts < RECENT_CACHE_TTL_MS) {
    return cached.games;
  }

  // 1. Source primaire : Steam IStoreQueryService (sort=12 Nouveautés populaires, jeux uniquement, déjà sortis)
  const filters: Record<string, unknown> = {
    released_only: true,
    type_filters: {
      include_games: true,
      include_dlc: false,
      include_hardware: false,
      include_software: false,
      include_demos: false,
      include_mods: false,
      include_videos: false,
    },
  };
  if (category?.steamTagId) {
    filters.tagids_must_match = [{ tagids: [category.steamTagId] }];
  }

  const inputJson = JSON.stringify({
    query: {
      filters,
      sort: 12,
      count: 150,
    },
    context: {
      language: lang,
      country_code: cc,
      steam_realm: 1,
    },
    data_request: {
      include_basic_info: true,
      include_release: true,
      include_reviews: true,
      include_assets: true,
    },
  });

  const queryData = await fetchSteamWebApiJson<SteamStoreQueryResponse>(
    `IStoreQueryService/Query/v1/?input_json=${encodeURIComponent(inputJson)}`,
    signal
  ).catch((err) => {
    if ((err as Error)?.name === "AbortError") throw err;
    return null;
  });

  const rawItems = queryData?.response?.store_items ?? [];
  if (rawItems.length > 0) {
    const nowSec = Math.floor(Date.now() / 1000);
    const collectWithinWindow = (windowSec: number): Game[] => {
      const minTs = nowSec - windowSec;
      const seen = new Set<number>();
      const list: Game[] = [];
      for (const item of rawItems) {
        if (item.visible === false) continue;
        if (item.type !== undefined && item.type !== 0) continue;
        if (item.item_type !== undefined && item.item_type !== 0) continue;
        if (item.release?.is_coming_soon) continue;
        const releaseTs = item.release?.steam_release_date ?? 0;
        if (releaseTs <= 0 || releaseTs > nowSec || releaseTs < minTs) continue;
        const appId = item.appid ?? item.id ?? 0;
        if (!appId || seen.has(appId)) continue;
        const mapped = mapSteamStoreQueryItem(item, category?.label);
        if (!mapped) continue;
        seen.add(appId);
        list.push(mapped);
      }
      return list;
    };

    let games = collectWithinWindow(RECENT_WINDOW_PRIMARY_SEC);
    if (games.length < 24) {
      games = collectWithinWindow(RECENT_WINDOW_FALLBACK_SEC);
    }

    if (games.length > 0) {
      recentCache.set(cacheKey, { games, ts: Date.now() });
      return games;
    }
  }

  // 2. Repli : Steam featuredcategories (strictement new_releases, sans top_sellers ni coming_soon)
  if (category) {
    return [];
  }

  const data = await fetchSteamStoreJson<{
    new_releases?: { items?: SteamFeaturedItem[] };
  }>(`featuredcategories?l=${lang}&cc=${cc}`, signal);
  if (!data) {
    throw new Error("Steam Store indisponible");
  }

  const seen = new Set<number>();
  const games: Game[] = [];
  for (const item of data.new_releases?.items ?? []) {
    if (!item.id || seen.has(item.id)) continue;
    if (item.type !== undefined && item.type !== 0) continue;
    if (item.windows_available === false) continue;
    if (isNonGameSteamItem(item.id, item.name)) continue;
    seen.add(item.id);
    const primaryFallback = item.header_image || item.large_capsule_image;
    const game = mapSteamBasicGame(item.id, item.name, primaryFallback, [
      item.large_capsule_image,
      item.small_capsule_image,
    ]);
    if (typeof item.final_price === "number") {
      game.isFree = item.final_price === 0 && !item.discounted;
    }
    games.push(game);
  }

  if (games.length > 0) {
    recentCache.set(cacheKey, { games, ts: Date.now() });
  }
  return games;
}

function searchCachedFallbackGames(query: string): Game[] {
  const q = normalizeGameTitle(query);
  if (!q) return [];
  const tokens = q.split(" ").filter(Boolean);
  const seen = new Set<string>();
  const scored: Array<{ game: Game; score: number }> = [];

  const consider = (game: Game) => {
    if (seen.has(game.id)) return;
    seen.add(game.id);
    const norm = normalizeGameTitle(game.title);
    if (!norm) return;
    let score = 0;
    if (norm === q) score = 100;
    else if (norm.startsWith(q)) score = 85;
    else if (norm.includes(q)) score = 70;
    else if (tokens.length > 0 && tokens.every((tok) => norm.includes(tok))) score = 55;
    if (score > 0) scored.push({ game, score });
  };

  for (const entry of recentCache.values()) {
    for (const g of entry.games) consider(g);
  }
  for (const entries of steamSpyCache.values()) {
    for (const e of entries) consider(e.game);
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 24)
    .map((x) => x.game);
}

function sortEntries(entries: SteamSpyEntry[], sort: CatalogSort): SteamSpyEntry[] {
  const copy = [...entries];
  if (sort === "trending") {
    return copy.sort((a, b) => b.ccu - a.ccu || b.totalVotes - a.totalVotes);
  }
  if (sort === "top_rated") {
    return copy.sort((a, b) => {
      const aQualified = a.totalVotes >= 500 ? 1 : 0;
      const bQualified = b.totalVotes >= 500 ? 1 : 0;
      if (aQualified !== bQualified) return bQualified - aQualified;
      return b.rating - a.rating || b.totalVotes - a.totalVotes;
    });
  }
  // popular (par défaut)
  return copy.sort(
    (a, b) =>
      b.ccu * 2 + b.totalVotes * 0.05 - (a.ccu * 2 + a.totalVotes * 0.05) ||
      b.ownersScore - a.ownersScore
  );
}

function isCatalogGameFree(game: Pick<Game, "isFree" | "genres">): boolean {
  return Boolean(
    game.isFree ||
      game.genres.some((g) => /free[\s-]*to[\s-]*play|f2p|gratuit/i.test(g))
  );
}

function applyFreeToPlayOrder(
  games: Game[],
  hideFreeToPlay: boolean,
  deprioritizeFreeToPlay: boolean
): Game[] {
  if (hideFreeToPlay) {
    return games.filter((g) => !isCatalogGameFree(g));
  }
  if (deprioritizeFreeToPlay) {
    const nonFree: Game[] = [];
    const free: Game[] = [];
    for (const g of games) {
      if (isCatalogGameFree(g)) free.push(g);
      else nonFree.push(g);
    }
    return [...nonFree, ...free];
  }
  return games;
}

export async function queryCatalogGames(
  params: CatalogQueryParams
): Promise<CatalogQueryResult> {
  const {
    query = "",
    sort = "popular",
    categoryId = null,
    limit = 24,
    offset = 0,
    hideFreeToPlay = false,
    deprioritizeFreeToPlay = false,
    signal,
  } = params;

  const trimmed = query.trim();

  // 1. Recherche libre sur tout le catalogue Steam (sans clé API) + Riot / Epic F2P
  if (trimmed) {
    const activeCat = categoryId
      ? CATALOG_CATEGORIES.find((c) => c.id === categoryId) ?? null
      : null;
    const externalMatches = matchExternalCatalogGames(trimmed).filter((g) => {
      if (!activeCat) return true;
      const ext = EXTERNAL_FREE_CATALOG_ENTRIES.find((e) => e.game.id === g.id);
      return ext ? ext.categoryIds.includes(activeCat.id) : true;
    });
    const cacheKey = `${getSteamLang()}:${getSteamCc()}:${activeCat?.id ?? "all"}:${trimmed.toLowerCase()}`;
    const cachedSearch = searchCache.get(cacheKey);
    if (cachedSearch && Date.now() - cachedSearch.ts < SEARCH_CACHE_TTL_MS) {
      const ordered = applyFreeToPlayOrder(
        cachedSearch.games,
        false,
        deprioritizeFreeToPlay
      );
      return {
        games: ordered,
        hasMore: false,
        total: cachedSearch.total,
      };
    }

    // Si un genre est actif en même temps que la recherche texte, utiliser Steam Store Search filtré jeux + tag
    if (activeCat) {
      const qs = buildSteamCategoryQuery(
        activeCat.steamTagId,
        "popular",
        0,
        50,
        getSteamLang(),
        getSteamCc(),
        { term: trimmed }
      );
      const payload = await fetchSteamStoreSearchJson<SteamSearchResultsPayload>(qs, signal).catch(
        (err) => {
          if ((err as Error)?.name === "AbortError") throw err;
          return null;
        }
      );
      if (payload?.results_html) {
        const parsed = parseSteamSearchResultsHtml(
          payload.results_html,
          activeCat.label,
          activeCat.steamTagId
        );
        const primary = parsed.filter((p) => p.hasPrimaryTag).map((p) => p.game);
        const secondary = parsed.filter((p) => !p.hasPrimaryTag).map((p) => p.game);
        const steamGames = primary.length > 0 ? [...primary, ...secondary] : secondary;
        const combined = [...externalMatches, ...steamGames];
        const total = combined.length;

        if (searchCache.size >= 100) {
          const firstKey = searchCache.keys().next().value;
          if (firstKey) searchCache.delete(firstKey);
        }
        searchCache.set(cacheKey, { games: combined, total, ts: Date.now() });

        const games = applyFreeToPlayOrder(combined, false, deprioritizeFreeToPlay);
        return { games, hasMore: false, total };
      }
    }

    const data = await fetchSteamStoreJson<{ items?: SteamStoreSearchItem[]; total?: number }>(
      `storesearch/?term=${encodeURIComponent(trimmed)}&l=${getSteamLang()}&cc=${getSteamCc()}`,
      signal,
      { allowDuringCooldown: true, retries: 1 }
    ).catch((err) => {
      if ((err as Error)?.name === "AbortError") throw err;
      return null;
    });
    if (!data) {
      const cachedFallbacks = searchCachedFallbackGames(trimmed);
      const seenFallback = new Set(externalMatches.map((g) => g.id));
      const combinedFallback = [
        ...externalMatches,
        ...cachedFallbacks.filter((g) => !seenFallback.has(g.id)),
      ];
      if (combinedFallback.length > 0) {
        const ordered = applyFreeToPlayOrder(
          combinedFallback,
          false,
          deprioritizeFreeToPlay
        );
        return {
          games: ordered,
          hasMore: false,
          total: ordered.length,
        };
      }
      throw new Error("Recherche Steam échouée");
    }
    const items = (data.items ?? []).filter(
      (it) => it && it.id && !isNonGameSteamItem(it.id, it.name)
    );
    const steamGames = items.map((it) => mapSteamBasicGame(it.id, it.name, it.tiny_image));
    const combined = [...externalMatches, ...steamGames];
    const total = (data.total ?? steamGames.length) + externalMatches.length;

    if (searchCache.size >= 100) {
      const firstKey = searchCache.keys().next().value;
      if (firstKey) searchCache.delete(firstKey);
    }
    searchCache.set(cacheKey, { games: combined, total, ts: Date.now() });

    const games = applyFreeToPlayOrder(
      combined,
      false,
      deprioritizeFreeToPlay
    );
    return {
      games,
      hasMore: false,
      total,
    };
  }

  // 2. Filtrage par genre ou tag (Nouveautés via IStoreQueryService, sinon Steam Store Search + fallback SteamSpy)
  if (categoryId) {
    const cat = CATALOG_CATEGORIES.find((c) => c.id === categoryId);
    if (cat) {
      if (sort === "recent") {
        const minRecentYear = new Date().getFullYear() - 1;
        const recentExternal = EXTERNAL_FREE_CATALOG_ENTRIES.filter(
          (entry) =>
            entry.categoryIds.includes(cat.id) &&
            entry.game.releaseYear >= minRecentYear
        ).map((entry) => entry.game);
        const steamRecentForCat = await fetchSteamRecent(signal, cat).catch((err) => {
          if ((err as Error)?.name === "AbortError") throw err;
          return [];
        });
        if (steamRecentForCat.length > 0 || recentExternal.length > 0) {
          const seenCat = new Set(recentExternal.map((g) => g.id));
          const ordered = applyFreeToPlayOrder(
            [...recentExternal, ...steamRecentForCat.filter((g) => !seenCat.has(g.id))],
            false,
            deprioritizeFreeToPlay
          );
          const slice = ordered.slice(offset, offset + limit);
          return {
            games: slice,
            hasMore: offset + limit < ordered.length,
            total: ordered.length,
          };
        }
      }

      const shouldHideF2P =
        hideFreeToPlay && (sort === "trending" || sort === "popular");
      const externalGames =
        sort === "recent"
          ? []
          : EXTERNAL_FREE_CATALOG_ENTRIES.filter((r) =>
              r.categoryIds.includes(cat.id)
            ).map((r) => r.game);

      try {
        // Demande un léger tampon pour compenser un éventuel filtrage Free-to-Play
        const minNeeded = offset + limit + (shouldHideF2P ? 24 : 0);
        const result = await fetchSteamCategoryGames(cat, sort, minNeeded, signal);
        const seenIds = new Set(result.games.map((g) => g.id));
        const merged = [
          ...result.games,
          ...externalGames.filter((g) => !seenIds.has(g.id)),
        ];
        const ordered = applyFreeToPlayOrder(
          merged,
          shouldHideF2P,
          deprioritizeFreeToPlay
        );
        const slice = ordered.slice(offset, offset + limit);
        const hasMore = offset + limit < ordered.length || result.hasMoreRemote;
        return {
          games: slice,
          hasMore,
          total: Math.max(ordered.length, result.total),
        };
      } catch (err) {
        if ((err as Error)?.name === "AbortError") throw err;
        // Fallback SteamSpy (filtré contre les logiciels utilitaires) si Steam Store Search échoue
        const qs =
          cat.kind === "genre"
            ? `request=genre&genre=${encodeURIComponent(cat.apiValue)}`
            : `request=tag&tag=${encodeURIComponent(cat.apiValue)}`;
        const entries = await fetchSteamSpyList(
          `${cat.kind}:${cat.apiValue}`,
          qs,
          cat.label,
          signal
        );
        const externalForCategory: SteamSpyEntry[] = EXTERNAL_FREE_CATALOG_ENTRIES.filter((r) =>
          r.categoryIds.includes(cat.id)
        ).map(({ game, ccu, totalVotes, rating, ownersScore }) => ({
          game,
          ccu,
          totalVotes,
          rating,
          ownersScore,
        }));
        const sorted = sortEntries(
          [...externalForCategory, ...entries],
          sort === "recent" ? "trending" : sort
        );
        const ordered = applyFreeToPlayOrder(
          sorted.map((e) => e.game),
          shouldHideF2P,
          deprioritizeFreeToPlay
        );
        const slice = ordered.slice(offset, offset + limit);
        return {
          games: slice,
          hasMore: offset + limit < ordered.length,
          total: ordered.length,
        };
      }
    }
  }

  // 3. Nouveautés / Récents (Steam IStoreQueryService + sorties récentes externes)
  if (sort === "recent") {
    const minRecentYear = new Date().getFullYear() - 1;
    const recentExternal = EXTERNAL_FREE_CATALOG_ENTRIES.filter(
      (entry) => entry.game.releaseYear >= minRecentYear
    ).map((entry) => entry.game);
    const steamRecent = await fetchSteamRecent(signal);
    const seenRecent = new Set(recentExternal.map((g) => g.id));
    const recent = applyFreeToPlayOrder(
      [...recentExternal, ...steamRecent.filter((g) => !seenRecent.has(g.id))],
      false,
      deprioritizeFreeToPlay
    );
    const slice = recent.slice(offset, offset + limit);
    return {
      games: slice,
      hasMore: offset + limit < recent.length,
      total: recent.length,
    };
  }

  // 4. Populaires / Tendances / Mieux notés (SteamSpy Top 100 + Riot / Epic F2P)
  const endpoint = sort === "top_rated" ? "top100forever" : "top100in2weeks";
  let entries: SteamSpyEntry[] = [];
  try {
    entries = await fetchSteamSpyList(
      endpoint,
      `request=${endpoint}`,
      undefined,
      signal
    );
  } catch (err) {
    if ((err as Error)?.name === "AbortError") throw err;
    const altKey = endpoint === "top100forever" ? "top100in2weeks" : "top100forever";
    const altCached = steamSpyCache.get(altKey);
    if (altCached && altCached.length > 0) {
      entries = altCached;
    } else {
      const recentFallback = await fetchSteamRecent(signal).catch(() => []);
      if (recentFallback.length > 0) {
        entries = recentFallback.map((game) => ({
          game,
          ccu: 0,
          totalVotes: 0,
          rating: game.rating ?? 0,
          ownersScore: 0,
        }));
      } else {
        throw err;
      }
    }
  }
  const externalEntries: SteamSpyEntry[] = EXTERNAL_FREE_CATALOG_ENTRIES.map(
    ({ game, ccu, totalVotes, rating, ownersScore }) => ({
      game,
      ccu,
      totalVotes,
      rating,
      ownersScore,
    })
  );
  const sorted = sortEntries([...externalEntries, ...entries], sort);
  const ordered = applyFreeToPlayOrder(
    sorted.map((e) => e.game),
    hideFreeToPlay && (sort === "trending" || sort === "popular"),
    deprioritizeFreeToPlay
  );
  const slice = ordered.slice(offset, offset + limit);
  return {
    games: slice,
    hasMore: offset + limit < ordered.length,
    total: ordered.length,
  };
}

export async function searchAnyGames(
  query: string,
  limit = 10,
  signal?: AbortSignal
): Promise<Game[]> {
  if (!query.trim()) return [];
  const res = await queryCatalogGames({ query, limit, offset: 0, signal });
  return res.games.slice(0, limit);
}

function normalizeGameTitle(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[™®©:’'"\-_.()\[\]!?,/\\]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function scoreTitleMatch(targetRaw: string, candidateRaw: string): number {
  const target = normalizeGameTitle(targetRaw);
  const candidate = normalizeGameTitle(candidateRaw);
  if (!target || !candidate) return 0;
  if (candidate === target) return 100;
  // Penalize non-game extras when looking up a base title
  const extraPenalty =
    /\b(soundtrack|ost|demo|playtest|prologue|artbook|trailer|dlc|pack|bundle|upgrade)\b/i.test(
      candidateRaw
    ) && !/\b(soundtrack|ost|demo|playtest|prologue|artbook|dlc)\b/i.test(targetRaw)
      ? -40
      : 0;
  if (candidate.startsWith(target + " ")) return 80 + extraPenalty;
  if (target.startsWith(candidate + " ")) return 70 + extraPenalty;
  if (candidate.includes(target)) return 60 + extraPenalty;

  const targetTokens = new Set(target.split(" ").filter(Boolean));
  const candTokens = candidate.split(" ").filter(Boolean);
  if (targetTokens.size === 0 || candTokens.length === 0) return 0;
  let overlap = 0;
  for (const tok of candTokens) {
    if (targetTokens.has(tok)) overlap++;
  }
  const ratio = overlap / Math.max(targetTokens.size, candTokens.length);
  return Math.round(ratio * 55) + extraPenalty;
}

export async function resolveMetadataForTitle(
  title: string,
  preferredSource?: Game["source"],
  existingSteamAppId?: number,
  signal?: AbortSignal,
  sgdbOptions?: { proxyUrl?: string; animated?: boolean }
): Promise<Partial<Game> | null> {
  const trimmed = title.trim();
  if (!trimmed && !existingSteamAppId) return null;

  // 1. Si on a déjà le steamAppId, enrichissement direct via appdetails + logo/icône SGDB
  if (existingSteamAppId && existingSteamAppId > 0) {
    const [details, sgdb] = await Promise.all([
      fetchSteamGameDetails(existingSteamAppId, signal),
      resolveSgdbArtworkForTitle(trimmed, {
        steamAppId: existingSteamAppId,
        proxyUrl: sgdbOptions?.proxyUrl,
        animated: sgdbOptions?.animated,
        onlyBrandAssets: true,
      }),
    ]);
    return {
      steamAppId: existingSteamAppId,
      coverUrl: steamCoverUrl(existingSteamAppId),
      heroUrl: details?.heroUrl || steamHeroUrl(existingSteamAppId),
      ...(details ?? {}),
      ...(sgdb?.logoUrl ? { logoUrl: sgdb.logoUrl } : {}),
      ...(sgdb?.iconUrl ? { iconUrl: sgdb.iconUrl } : {}),
      ...(sgdb?.sgdbGameId ? { sgdbGameId: sgdb.sgdbGameId } : {}),
    };
  }

  // 2. Recherche sur catalogue externe (Riot / Epic F2P) + Steam Store
  const candidates = await searchAnyGames(trimmed, 8, signal).catch(() => []);

  let best: Game | null = null;
  let bestScore = 0;
  for (const cand of candidates) {
    let score = scoreTitleMatch(trimmed, cand.title);
    if (preferredSource && cand.source === preferredSource && score >= 60) {
      score += 10;
    }
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  // 3. Fallback complet SteamGridDB si aucun match Steam/catalogue
  if (!best || bestScore < 45) {
    const sgdb = await resolveSgdbArtworkForTitle(trimmed, {
      proxyUrl: sgdbOptions?.proxyUrl,
      animated: sgdbOptions?.animated,
    });
    if (!sgdb) return null;
    return {
      sgdbGameId: sgdb.sgdbGameId,
      coverUrl: sgdb.coverUrl || undefined,
      heroUrl: sgdb.heroUrl || sgdb.coverUrl || undefined,
      logoUrl: sgdb.logoUrl || undefined,
      iconUrl: sgdb.iconUrl || undefined,
    };
  }

  const patch: Partial<Game> = {
    coverUrl: best.coverUrl || undefined,
    heroUrl: best.heroUrl || best.coverUrl || undefined,
    developer: best.developer || undefined,
    releaseYear: best.releaseYear || undefined,
    genres: best.genres?.length ? best.genres : undefined,
    description: best.description || undefined,
    rating: best.rating,
    isFree: best.isFree,
    storeUrl: best.storeUrl,
    steamAppId: best.steamAppId > 0 ? best.steamAppId : undefined,
  };

  if (best.steamAppId > 0) {
    const details = await fetchSteamGameDetails(best.steamAppId, signal);
    if (details) {
      Object.assign(patch, details);
      patch.coverUrl = best.coverUrl || steamCoverUrl(best.steamAppId);
      patch.heroUrl = details.heroUrl || best.heroUrl || steamHeroUrl(best.steamAppId);
    }
  }

  const missingArtwork = !patch.coverUrl || !patch.heroUrl;
  const sgdb = await resolveSgdbArtworkForTitle(trimmed, {
    steamAppId: best.steamAppId > 0 ? best.steamAppId : undefined,
    proxyUrl: sgdbOptions?.proxyUrl,
    animated: sgdbOptions?.animated,
    onlyBrandAssets: !missingArtwork,
  });
  if (sgdb) {
    patch.sgdbGameId = sgdb.sgdbGameId;
    if (!patch.coverUrl && sgdb.coverUrl) patch.coverUrl = sgdb.coverUrl;
    if (!patch.heroUrl && sgdb.heroUrl) patch.heroUrl = sgdb.heroUrl;
    if (sgdb.logoUrl) patch.logoUrl = sgdb.logoUrl;
    if (sgdb.iconUrl) patch.iconUrl = sgdb.iconUrl;
  }

  return patch;
}

// Enrichissement lazy en français de la fiche d'un jeu (description, genres, studio, année)
const detailsCache = new Map<string, Partial<Game>>();
const resolvedCoverCache = new Map<number, string | null>();

interface SteamAppDetailsResponse {
  [appId: string]: {
    success: boolean;
    data?: {
      name?: string;
      is_free?: boolean;
      short_description?: string;
      header_image?: string;
      capsule_image?: string;
      developers?: string[];
      publishers?: string[];
      genres?: Array<{ description: string }>;
      release_date?: { date?: string };
      metacritic?: { score?: number };
      background_raw?: string;
      screenshots?: Array<{
        id: number;
        path_thumbnail: string;
        path_full: string;
      }>;
      movies?: Array<{
        id: number;
        name: string;
        thumbnail: string;
        webm?: { "480"?: string; max?: string };
        mp4?: { "480"?: string; max?: string };
        hls_h264?: string;
        highlight?: boolean;
      }>;
    };
  };
}

function toHttps(url?: string): string | undefined {
  if (!url) return undefined;
  return url.replace(/^http:\/\//i, "https://");
}

const inFlightCoverResolves = new Map<number, Promise<string | null>>();
let activeCoverResolves = 0;
const MAX_CONCURRENT_COVER_RESOLVES = 2;
const coverResolveQueue: Array<() => void> = [];

function acquireCoverResolveSlot(): Promise<void> {
  if (activeCoverResolves < MAX_CONCURRENT_COVER_RESOLVES) {
    activeCoverResolves += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    coverResolveQueue.push(() => {
      activeCoverResolves += 1;
      resolve();
    });
  });
}

function releaseCoverResolveSlot(): void {
  activeCoverResolves = Math.max(0, activeCoverResolves - 1);
  const next = coverResolveQueue.shift();
  if (next) {
    setTimeout(next, 180);
  }
}

export async function resolveHashedSteamCover(
  appId: number,
  signal?: AbortSignal
): Promise<string | null> {
  if (!appId) return null;
  if (resolvedCoverCache.has(appId)) {
    return resolvedCoverCache.get(appId) ?? null;
  }
  const known = knownCoverFallbacks.get(appId);
  if (known && known.length > 0) {
    resolvedCoverCache.set(appId, known[0]);
    return known[0];
  }
  if (Date.now() < steamStoreRateLimitedUntil) {
    return null;
  }

  const existing = inFlightCoverResolves.get(appId);
  if (existing) return existing;

  const promise = (async (): Promise<string | null> => {
    await acquireCoverResolveSlot();
    try {
      if (signal?.aborted || Date.now() < steamStoreRateLimitedUntil) {
        return null;
      }
      const json = await fetchSteamStoreJson<SteamAppDetailsResponse>(
        `appdetails?appids=${appId}&l=${getSteamLang()}`,
        signal,
        { allowDuringCooldown: false, retries: 0 }
      );
      if (!json) return null;
      const d = json[String(appId)]?.data;
      const url = toHttps(d?.header_image || d?.capsule_image) ?? null;
      resolvedCoverCache.set(appId, url);
      if (url) registerSteamCoverFallbacks(appId, url);
      return url;
    } catch {
      return null;
    } finally {
      releaseCoverResolveSlot();
    }
  })();

  inFlightCoverResolves.set(appId, promise);
  try {
    return await promise;
  } finally {
    inFlightCoverResolves.delete(appId);
  }
}

export async function fetchSteamGameDetails(
  appId: number,
  signal?: AbortSignal
): Promise<Partial<Game> | null> {
  if (!appId) return null;
  const lang = getSteamLang();
  const cacheKey = `${appId}:${lang}`;
  const cached = detailsCache.get(cacheKey);
  if (cached) return cached;

  try {
    const json = await fetchSteamStoreJson<SteamAppDetailsResponse>(
      `appdetails?appids=${appId}&l=${lang}`,
      signal
    );
    if (!json) return null;
    const entry = json[String(appId)];
    if (!entry?.success || !entry.data) return null;

    const d = entry.data;
    const yearMatch = d.release_date?.date?.match(/\b(19|20)\d{2}\b/);
    const hashedCover = d.header_image || d.capsule_image || undefined;
    if (hashedCover) resolvedCoverCache.set(appId, hashedCover);
    const screenshots = (d.screenshots ?? [])
      .map((s) => ({
        id: s.id,
        thumbnailUrl: toHttps(s.path_thumbnail) ?? "",
        fullUrl: toHttps(s.path_full) ?? "",
      }))
      .filter((s) => Boolean(s.fullUrl));

    const movies = (d.movies ?? [])
      .map((m) => ({
        id: m.id,
        name: m.name || "Trailer",
        thumbnailUrl: toHttps(m.thumbnail) ?? "",
        mp4Url: toHttps(m.mp4?.max || m.mp4?.["480"]),
        webmUrl: toHttps(m.webm?.max || m.webm?.["480"]),
        hlsUrl: toHttps(m.hls_h264),
        highlight: Boolean(m.highlight),
      }))
      .filter((m) => Boolean(m.mp4Url || m.webmUrl || m.hlsUrl))
      .sort((a, b) => Number(b.highlight) - Number(a.highlight));

    const patch: Partial<Game> = {
      developer: d.developers?.[0] || d.publishers?.[0] || undefined,
      description: d.short_description?.replace(/<[^>]+>/g, "").trim() || undefined,
      genres: d.genres?.map((g) => g.description).slice(0, 4),
      releaseYear: yearMatch ? Number(yearMatch[0]) : undefined,
      rating: d.metacritic?.score,
      isFree: d.is_free === true ? true : undefined,
      heroUrl:
        steamHeroUrl(appId) ||
        screenshots[0]?.thumbnailUrl ||
        hashedCover ||
        d.background_raw,
      screenshots,
      movies,
    };
    detailsCache.set(cacheKey, patch);
    return patch;
  } catch {
    return null;
  }
}
