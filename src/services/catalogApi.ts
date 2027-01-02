import type { Game } from "@/types/gmcl";
import { useUiStore } from "@/stores/useUiStore";
import { isTauri, netFetchSteamSpy, netFetchSteamStore } from "@/services/tauriBridge";
import { resolveSgdbArtworkForTitle } from "@/services/sgdbApi";

async function fetchSteamStoreJson<T>(
  pathAndQuery: string,
  signal?: AbortSignal
): Promise<T | null> {
  if (isTauri()) {
    const raw = await netFetchSteamStore(pathAndQuery);
    return JSON.parse(raw) as T;
  }
  const res = await fetch(`/api/steam-store/${pathAndQuery}`, { signal });
  if (!res.ok) return null;
  return (await res.json()) as T;
}

async function fetchSteamSpyJson<T>(
  queryString: string,
  signal?: AbortSignal
): Promise<T> {
  if (isTauri()) {
    const raw = await netFetchSteamSpy(queryString);
    return JSON.parse(raw) as T;
  }
  const res = await fetch(`/api/steamspy?${queryString}`, { signal });
  if (!res.ok) {
    throw new Error(`Catalogue SteamSpy indisponible (${res.status})`);
  }
  return (await res.json()) as T;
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
  { id: "action", label: "Action", kind: "genre", apiValue: "Action" },
  { id: "rpg", label: "RPG", kind: "genre", apiValue: "RPG" },
  { id: "adventure", label: "Aventure", kind: "genre", apiValue: "Adventure" },
  { id: "indie", label: "Indie", kind: "genre", apiValue: "Indie" },
  { id: "strategy", label: "Stratégie", kind: "genre", apiValue: "Strategy" },
  { id: "simulation", label: "Simulation", kind: "genre", apiValue: "Simulation" },
  { id: "shooter", label: "Shooter", kind: "tag", apiValue: "Shooter" },
  { id: "open-world", label: "Monde ouvert", kind: "tag", apiValue: "Open World" },
  { id: "survival", label: "Survie", kind: "tag", apiValue: "Survival" },
  { id: "horror", label: "Horreur", kind: "tag", apiValue: "Horror" },
  { id: "roguelike", label: "Roguelike", kind: "tag", apiValue: "Roguelike" },
  { id: "souls-like", label: "Souls-like", kind: "tag", apiValue: "Souls-like" },
  { id: "coop", label: "Co-op", kind: "tag", apiValue: "Co-op" },
  { id: "platformer", label: "Plateforme", kind: "tag", apiValue: "Platformer" },
  { id: "fighting", label: "Combat", kind: "tag", apiValue: "Fighting" },
  { id: "racing", label: "Course", kind: "genre", apiValue: "Racing" },
  { id: "sports", label: "Sport", kind: "genre", apiValue: "Sports" },
  { id: "puzzle", label: "Puzzle", kind: "tag", apiValue: "Puzzle" },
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

const EXTERNAL_FREE_CATALOG_ENTRIES: ExternalCatalogEntry[] = [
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
    const candidates = [
      `${STEAM_CDN}/${appId}/library_600x900.jpg`,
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
    const candidates = [
      `${STEAM_CDN}/${game.steamAppId}/library_hero.jpg`,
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
  name: string;
  header_image?: string;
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

function mapSteamBasicGame(appId: number, name: string, fallbackImg?: string): Game {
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
    heroUrl: steamHeroUrl(appId) || fallbackImg || "",
    installed: false,
    favorite: false,
    playtimeMinutes: 0,
    weeklyActivity: [],
    releases: [],
  };
}

// Cache mémoire pour éviter les appels répétés lors du tri / pagination
const steamSpyCache = new Map<string, SteamSpyEntry[]>();
let featuredRecentCache: Game[] | null = null;

async function fetchSteamSpyList(
  cacheKey: string,
  queryString: string,
  categoryLabel?: string,
  signal?: AbortSignal
): Promise<SteamSpyEntry[]> {
  const cached = steamSpyCache.get(cacheKey);
  if (cached) return cached;

  const data = await fetchSteamSpyJson<Record<string, SteamSpyRaw>>(queryString, signal);
  const entries = Object.values(data)
    .filter((item) => item && item.appid && item.name)
    .map((item) => mapSteamSpyEntry(item, categoryLabel));

  steamSpyCache.set(cacheKey, entries);
  return entries;
}

async function fetchSteamRecent(signal?: AbortSignal): Promise<Game[]> {
  if (featuredRecentCache) return featuredRecentCache;

  const data = await fetchSteamStoreJson<{
    new_releases?: { items?: SteamFeaturedItem[] };
    top_sellers?: { items?: SteamFeaturedItem[] };
    coming_soon?: { items?: SteamFeaturedItem[] };
  }>(`featuredcategories?l=${getSteamLang()}&cc=${getSteamCc()}`, signal);
  if (!data) {
    throw new Error("Steam Store indisponible");
  }

  const buckets = [
    ...(data.new_releases?.items ?? []),
    ...(data.top_sellers?.items ?? []),
    ...(data.coming_soon?.items ?? []),
  ];

  const seen = new Set<number>();
  const games: Game[] = [];
  for (const item of buckets) {
    if (!item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    games.push(mapSteamBasicGame(item.id, item.name, item.header_image));
  }

  featuredRecentCache = games;
  return games;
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
    const externalMatches = matchExternalCatalogGames(trimmed);
    const data = await fetchSteamStoreJson<{ items?: SteamStoreSearchItem[]; total?: number }>(
      `storesearch/?term=${encodeURIComponent(trimmed)}&l=${getSteamLang()}&cc=${getSteamCc()}`,
      signal
    ).catch(() => null);
    if (!data) {
      if (externalMatches.length > 0) {
        const ordered = applyFreeToPlayOrder(
          externalMatches,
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
    const items = data.items ?? [];
    const steamGames = items.map((it) => mapSteamBasicGame(it.id, it.name, it.tiny_image));
    const games = applyFreeToPlayOrder(
      [...externalMatches, ...steamGames],
      false,
      deprioritizeFreeToPlay
    );
    return {
      games,
      hasMore: false,
      total: (data.total ?? steamGames.length) + externalMatches.length,
    };
  }

  // 2. Filtrage par genre ou tag (SteamSpy : +500 jeux par genre/tag + Riot / Epic F2P)
  if (categoryId) {
    const cat = CATALOG_CATEGORIES.find((c) => c.id === categoryId);
    if (cat) {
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
  }

  // 3. Nouveautés / Récents (Steam Featured)
  if (sort === "recent") {
    const recent = applyFreeToPlayOrder(
      await fetchSteamRecent(signal),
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
  const entries = await fetchSteamSpyList(
    endpoint,
    `request=${endpoint}`,
    undefined,
    signal
  );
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

export async function resolveHashedSteamCover(
  appId: number,
  signal?: AbortSignal
): Promise<string | null> {
  if (!appId) return null;
  if (resolvedCoverCache.has(appId)) {
    return resolvedCoverCache.get(appId) ?? null;
  }
  try {
    const json = await fetchSteamStoreJson<SteamAppDetailsResponse>(
      `appdetails?appids=${appId}&l=${getSteamLang()}`,
      signal
    );
    if (!json) return null;
    const d = json[String(appId)]?.data;
    const url = d?.header_image || d?.capsule_image || null;
    resolvedCoverCache.set(appId, url);
    return url;
  } catch {
    return null;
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
