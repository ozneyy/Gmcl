import {
  isTauri,
  sgdbGetArtwork,
  sgdbGetGameBySteamId,
  sgdbGetStatus,
  sgdbSearchGames,
  type SgdbAsset,
  type SgdbGame,
} from "@/services/tauriBridge";

export interface SgdbArtworkBundle {
  sgdbGameId: number;
  coverUrl?: string;
  heroUrl?: string;
  logoUrl?: string;
  iconUrl?: string;
}

export function cleanTitleForSgdb(raw: string): string {
  return raw
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(v?\d+(?:\.\d+)+|repack|fitgirl|dodi|elamigos|gog|codex|rune|tenoke|build\s*\d+)\b/gi, " ")
    .replace(/[._]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[™®©:'’\-_,./\\()[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function scoreSgdbTitle(query: string, candidate: string): number {
  const q = normalizeForMatch(query);
  const c = normalizeForMatch(candidate);
  if (!q || !c) return 0;
  if (q === c) return 100;
  if (c.startsWith(q)) return 88;
  if (q.startsWith(c) && c.length >= 4) return 78;

  const qTokens = q.split(" ").filter((t) => t.length > 1);
  const cTokens = new Set(c.split(" ").filter((t) => t.length > 1));
  if (qTokens.length === 0) return 0;
  let hits = 0;
  for (const tok of qTokens) {
    if (cTokens.has(tok)) hits += 1;
  }
  const ratio = hits / qTokens.length;
  return Math.round(ratio * 75);
}

function pickBestAsset(assets: SgdbAsset[]): SgdbAsset | undefined {
  if (assets.length === 0) return undefined;
  return assets[0];
}

export async function resolveSgdbArtworkForTitle(
  title: string,
  options?: {
    steamAppId?: number;
    proxyUrl?: string;
    animated?: boolean;
    onlyBrandAssets?: boolean;
  }
): Promise<SgdbArtworkBundle | null> {
  if (!isTauri()) return null;

  try {
    const status = await sgdbGetStatus(options?.proxyUrl);
    if (status.mode === "unconfigured") return null;

    let matchedGame: SgdbGame | null = null;
    if (options?.steamAppId && options.steamAppId > 0) {
      matchedGame = await sgdbGetGameBySteamId(
        options.steamAppId,
        options.proxyUrl
      ).catch(() => null);
    }

    if (!matchedGame) {
      const cleaned = cleanTitleForSgdb(title) || title.trim();
      if (!cleaned) return null;
      const candidates = await sgdbSearchGames(cleaned, options?.proxyUrl).catch(
        () => []
      );
      if (candidates.length === 0) return null;

      let best: SgdbGame | null = null;
      let bestScore = 0;
      for (const cand of candidates) {
        const score =
          scoreSgdbTitle(cleaned, cand.name) + (cand.verified ? 4 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = cand;
        }
      }
      if (!best || bestScore < 55) return null;
      matchedGame = best;
    }

    const reqOpts = {
      animated: Boolean(options?.animated),
      proxyUrl: options?.proxyUrl,
    };

    if (options?.onlyBrandAssets) {
      const [logos, icons] = await Promise.all([
        sgdbGetArtwork(matchedGame.id, "logos", reqOpts).catch(() => []),
        sgdbGetArtwork(matchedGame.id, "icons", reqOpts).catch(() => []),
      ]);
      const bestLogo = pickBestAsset(logos);
      const bestIcon = pickBestAsset(icons);
      if (!bestLogo && !bestIcon) return null;
      return {
        sgdbGameId: matchedGame.id,
        logoUrl: bestLogo?.url,
        iconUrl: bestIcon?.url,
      };
    }

    const [grids, heroes, logos, icons] = await Promise.all([
      sgdbGetArtwork(matchedGame.id, "grids", reqOpts).catch(() => []),
      sgdbGetArtwork(matchedGame.id, "heroes", reqOpts).catch(() => []),
      sgdbGetArtwork(matchedGame.id, "logos", reqOpts).catch(() => []),
      sgdbGetArtwork(matchedGame.id, "icons", reqOpts).catch(() => []),
    ]);

    const bestGrid = pickBestAsset(grids);
    const bestHero = pickBestAsset(heroes);
    const bestLogo = pickBestAsset(logos);
    const bestIcon = pickBestAsset(icons);

    if (!bestGrid && !bestHero && !bestLogo && !bestIcon) return null;

    return {
      sgdbGameId: matchedGame.id,
      coverUrl: bestGrid?.url,
      heroUrl: bestHero?.url,
      logoUrl: bestLogo?.url,
      iconUrl: bestIcon?.url,
    };
  } catch {
    return null;
  }
}
