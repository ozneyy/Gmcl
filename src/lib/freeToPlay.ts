import { resolveGameSource } from "@/components/ui/SourceBadge";
import { openExternal } from "@/services/tauriBridge";
import type { Game } from "@/types/gmcl";

export function isGameFreeToPlay(game: Pick<Game, "isFree" | "genres">): boolean {
  return Boolean(
    game.isFree ||
      game.genres.some((g) => /free[\s-]*to[\s-]*play|f2p|gratuit/i.test(g))
  );
}

export function getFreeToPlayDownloadUrl(
  game: Pick<Game, "title" | "source" | "steamAppId" | "releases" | "storeUrl">
): string | null {
  if (game.storeUrl) {
    return game.storeUrl;
  }

  const source = resolveGameSource(game);

  if (source === "steam" && game.steamAppId > 0) {
    return `https://store.steampowered.com/app/${game.steamAppId}/`;
  }

  if (source === "epic") {
    return `https://store.epicgames.com/fr/browse?q=${encodeURIComponent(
      game.title
    )}&sortBy=relevancy&sortDir=DESC&count=40`;
  }

  if (source === "riot") {
    return "https://www.riotgames.com/fr/games";
  }

  return null;
}

export function getFreeToPlayStoreLabel(
  game: Pick<Game, "source" | "steamAppId" | "releases">
): string {
  const source = resolveGameSource(game);
  if (source === "steam") return "Steam";
  if (source === "epic") return "Epic Games";
  if (source === "riot") return "Riot Games";
  return "la boutique";
}

export function openExternalUrl(url: string): void {
  void openExternal(url);
}
