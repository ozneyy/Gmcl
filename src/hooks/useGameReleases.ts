import { useEffect, useMemo, useState } from "react";
import { useAppStore } from "@/stores/useAppStore";
import { queryReleasesForGame } from "@/services/sourcesService";
import type { Game, GameRelease } from "@/types/gmcl";

export function useGameReleases(game: Game | null | undefined): {
  releases: GameRelease[];
  loading: boolean;
  hasSyncedSources: boolean;
} {
  const sources = useAppStore((s) => s.sources);
  const sourcesVersion = useAppStore((s) => s.sourcesVersion);
  const debridAccounts = useAppStore((s) => s.debridAccounts);

  const enabledSourceIds = useMemo(
    () => sources.filter((s) => s.enabled).map((s) => s.id),
    [sources]
  );
  const hasSyncedSources = useMemo(
    () => sources.some((s) => s.enabled && s.entriesCount > 0),
    [sources]
  );
  const hasActiveDebrid = useMemo(
    () => debridAccounts.some((d) => d.enabled && d.status === "connected"),
    [debridAccounts]
  );

  const [matched, setMatched] = useState<GameRelease[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!game?.title || !hasSyncedSources) {
      setMatched([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    void queryReleasesForGame(game.title, enabledSourceIds, hasActiveDebrid, 50)
      .then((res) => {
        if (!cancelled) {
          setMatched(res);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setMatched([]);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [game?.title, enabledSourceIds, hasActiveDebrid, hasSyncedSources, sourcesVersion]);

  const releases = useMemo(() => {
    if (matched.length > 0) return matched;
    // Fallback sur les releases mockées uniquement si aucune source réelle n'est encore indexée
    if (!hasSyncedSources && game?.releases?.length) return game.releases;
    return [];
  }, [matched, hasSyncedSources, game?.releases]);

  return { releases, loading, hasSyncedSources };
}
