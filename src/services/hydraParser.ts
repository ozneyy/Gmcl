import type {
  GameRelease,
  HydraRawDownload,
  HydraRawManifest,
  IndexedReleaseRecord,
  ReleaseProtocol,
} from "@/types/gmcl";

const STOP_WORDS = new Set([
  "the",
  "of",
  "and",
  "a",
  "an",
  "in",
  "on",
  "at",
  "to",
  "for",
  "by",
  "with",
  "from",
  "le",
  "la",
  "les",
  "de",
  "du",
  "des",
  "et",
]);

const ROMAN_TO_ARABIC: Record<string, string> = {
  ii: "2",
  iii: "3",
  iv: "4",
  v: "5",
  vi: "6",
  vii: "7",
  viii: "8",
  ix: "9",
  x: "10",
  xi: "11",
  xii: "12",
  xiii: "13",
  xiv: "14",
  xv: "15",
  xvi: "16",
};

const BONUS_CONTENT_TOKENS = [
  "soundtrack",
  "ost",
  "artbook",
  "wallpaper",
  "dedicated server",
  "modpack",
  "trainer",
  "bonus content",
  "dlc pack",
  "unlocker",
];

const KNOWN_HOSTERS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /^magnet:/i, label: "Magnet" },
  { pattern: /fuckingfast\.co/i, label: "FuckingFast" },
  { pattern: /gofile\.io/i, label: "Gofile" },
  { pattern: /1fichier\.com/i, label: "1Fichier" },
  { pattern: /pixeldrain\.com/i, label: "Pixeldrain" },
  { pattern: /buzzheavier\.com|bzzhr\.(co|to)/i, label: "Buzzheavier" },
  { pattern: /fileditchfiles\.|fileditch\./i, label: "FileDitch" },
  { pattern: /megadb\.net/i, label: "MegaDB" },
  { pattern: /datanodes\.to/i, label: "Datanodes" },
  { pattern: /qiwi\.gg/i, label: "Qiwi" },
  { pattern: /mega\.nz/i, label: "MEGA" },
  { pattern: /mediafire\.com/i, label: "MediaFire" },
  { pattern: /rapidgator\.net/i, label: "Rapidgator" },
  { pattern: /ddownload\.com/i, label: "DDownload" },
  { pattern: /send\.cm/i, label: "Send.cm" },
  { pattern: /ranoz\.gg/i, label: "Ranoz" },
  { pattern: /vikingfile\.com/i, label: "VikingFile" },
  { pattern: /akira\.box|akirabox/i, label: "AkiraBox" },
  { pattern: /filecrypt\./i, label: "FileCrypt" },
  { pattern: /rootz\.so/i, label: "Rootz" },
];

export interface TokenIndex {
  byToken: Map<string, IndexedReleaseRecord[]>;
  byExact: Map<string, IndexedReleaseRecord[]>;
}

export function validateHydraManifest(raw: unknown): HydraRawManifest {
  if (!raw || typeof raw !== "object") {
    throw new Error("Le fichier JSON n'est pas un objet valide.");
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.downloads)) {
    throw new Error("Format Hydra invalide : champ 'downloads[]' manquant.");
  }
  const name =
    typeof obj.name === "string" && obj.name.trim()
      ? obj.name.trim()
      : "Source Hydra";

  const downloads: HydraRawDownload[] = [];
  for (let i = 0; i < obj.downloads.length; i++) {
    const item = obj.downloads[i] as Record<string, unknown> | null;
    if (!item || typeof item !== "object") continue;
    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (!title) continue;
    const rawUris = Array.isArray(item.uris)
      ? item.uris.filter((u): u is string => typeof u === "string" && u.trim().length > 0)
      : [];
    if (rawUris.length === 0) continue;

    downloads.push({
      title,
      uris: rawUris.map((u) => u.trim()),
      uploadDate: typeof item.uploadDate === "string" ? item.uploadDate : undefined,
      fileSize: typeof item.fileSize === "string" ? item.fileSize : undefined,
    });
  }

  return { name, downloads };
}

export function parseFileSize(raw?: string): { bytes: number; label: string } {
  if (!raw || typeof raw !== "string") {
    return { bytes: 0, label: "Taille inconnue" };
  }
  const cleaned = raw.trim();
  if (!cleaned || /^(n\/a|unknown|none|-|\?)$/i.test(cleaned)) {
    return { bytes: 0, label: "Taille inconnue" };
  }

  const match = cleaned.match(/(\d+(?:[.,]\d+)?)\s*(tb|tib|gb|gib|mb|mib|kb|kib|b)\b/i);
  if (!match) {
    return { bytes: 0, label: cleaned };
  }

  const value = Number(match[1].replace(",", "."));
  const unit = match[2].toLowerCase();
  if (!Number.isFinite(value) || value < 0) {
    return { bytes: 0, label: cleaned };
  }

  const multipliers: Record<string, number> = {
    b: 1,
    kb: 1024,
    kib: 1024,
    mb: 1024 ** 2,
    mib: 1024 ** 2,
    gb: 1024 ** 3,
    gib: 1024 ** 3,
    tb: 1024 ** 4,
    tib: 1024 ** 4,
  };

  const bytes = Math.round(value * (multipliers[unit] ?? 1));
  const displayUnit = unit.startsWith("t")
    ? "To"
    : unit.startsWith("g")
      ? "Go"
      : unit.startsWith("m")
        ? "Mo"
        : unit.startsWith("k")
          ? "Ko"
          : "o";
  const formatted = `${value >= 100 ? value.toFixed(0) : value.toFixed(1).replace(/\.0$/, "")} ${displayUnit}`;
  return { bytes, label: formatted };
}

export function getMirrorPriority(uri: string): number {
  const lower = uri.toLowerCase();
  // 1. Liens directs vers une archive / exécutable ou FileDitch
  if (/fileditchfiles\.|fileditch\./i.test(lower) || /\.(rar|zip|7z|iso|exe)(\?|$)/i.test(lower)) {
    return 10;
  }
  // 2. Hébergeurs DDL résolus nativement sans captcha
  if (/pixeldrain\.com/i.test(lower)) return 20;
  if (/buzzheavier\.com|bzzhr\.(co|to)/i.test(lower)) return 25;
  if (/fuckingfast\.co/i.test(lower)) return 30;
  if (/mediafire\.com/i.test(lower)) return 35;
  // 3. Magnet / Torrent
  if (/^magnet:/i.test(lower) || /\.torrent(\?|$)/i.test(lower)) return 40;
  // 4. Hébergeurs protégés anti-bot / captcha (Gofile, MegaDB, 1Fichier, etc.)
  if (/gofile\.io/i.test(lower)) return 80;
  if (/megadb\.net|1fichier\.com|datanodes\.to|rapidgator\.net/i.test(lower)) return 90;
  return 50;
}

export function sortPreferredUris(uris: string[]): string[] {
  return [...uris].sort((a, b) => getMirrorPriority(a) - getMirrorPriority(b));
}

export function detectUriProtocol(uri: string): ReleaseProtocol {
  if (/^magnet:/i.test(uri) || /\.torrent(\?|$)/i.test(uri)) {
    return "torrent";
  }
  return "ddl";
}

export function detectHosterLabel(uri: string): string {
  for (const h of KNOWN_HOSTERS) {
    if (h.pattern.test(uri)) return h.label;
  }
  try {
    const parsed = new URL(uri);
    return parsed.hostname.replace(/^www\./i, "");
  } catch {
    return "Lien";
  }
}

export function extractReleaseMetadata(title: string, uris: string[]) {
  const versionMatch = title.match(
    /\b(v\d+(?:\.\d+){1,3}[a-z0-9._-]*|build[\s._-]?\d{4,}|update[\s._-]?\d+(?:\.\d+)*)\b/i
  );
  const version = versionMatch ? versionMatch[1].trim() : undefined;

  const groupPatterns: Array<{ re: RegExp; label: string }> = [
    { re: /fitgirl/i, label: "FitGirl" },
    { re: /\bdodi\b/i, label: "DODI" },
    { re: /elamigos/i, label: "ElAmigos" },
    { re: /steamrip/i, label: "SteamRIP" },
    { re: /online[\s-]?fix/i, label: "Online-Fix" },
    { re: /\bgog\b/i, label: "GOG" },
    { re: /\bkaos\b/i, label: "KaOs" },
    { re: /\bemp(ress)?\b/i, label: "EMPRESS" },
    { re: /\brune\b/i, label: "RUNE" },
    { re: /\btenoke\b/i, label: "TENOKE" },
    { re: /\binsaneramzes\b/i, label: "InsaneRamZes" },
    { re: /\bxatab\b/i, label: "Xatab" },
    { re: /\bportable\b/i, label: "Portable" },
  ];
  let repackGroup: string | undefined;
  for (const gp of groupPatterns) {
    if (gp.re.test(title)) {
      repackGroup = gp.label;
      break;
    }
  }

  const editionMatch = title.match(
    /\b(ultimate|definitive|complete|goty|game of the year|deluxe|gold|anniversary|director'?s cut|enhanced|remastered|collector'?s|legendary|premium)\s*(edition)?\b/i
  );
  const edition = editionMatch ? editionMatch[0].trim() : undefined;

  const langMatch = title.match(/\b(multi\s?\d+|fr(?:ench)?|en(?:glish)?)\b/i);
  const languages = langMatch ? langMatch[1].toUpperCase().replace(/\s+/g, "") : undefined;

  let archiveType: GameRelease["archiveType"];
  if (/\.iso\b/i.test(title)) archiveType = "iso";
  else if (/\.7z\b/i.test(title)) archiveType = "7z";
  else if (/\.rar\b/i.test(title)) archiveType = "rar";
  else if (/\.zip\b/i.test(title)) archiveType = "zip";
  else if (/repack|setup|gog/i.test(title)) archiveType = "setup";

  const hostersSet = new Set<string>();
  let hasMagnet = false;
  let hasDdl = false;
  for (const u of uris) {
    const proto = detectUriProtocol(u);
    if (proto === "torrent") hasMagnet = true;
    else hasDdl = true;
    hostersSet.add(detectHosterLabel(u));
  }

  // Priorité protocole principal : torrent si magnet présent, sinon ddl
  const protocol: ReleaseProtocol = hasMagnet ? "torrent" : hasDdl ? "ddl" : "torrent";
  const hosters = Array.from(hostersSet);

  return {
    version,
    repackGroup,
    edition,
    languages,
    archiveType,
    protocol,
    hosters,
  };
}

export function normalizeGameTitle(raw: string): {
  clean: string;
  tokens: string[];
  numbers: string[];
} {
  let s = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[™®©]/g, "")
    .replace(/&/g, " and ");

  // Retirer les crochets [FitGirl Repack], {xxx}
  s = s.replace(/\[[^\]]*\]/g, " ").replace(/\{[^}]*\}/g, " ");
  // Retirer les parenthèses contenant versions, langues, repacks, années ou DLC
  s = s.replace(
    /\([^)]*(?:v\d|build|multi|repack|dlc|edition|gog|fitgirl|dodi|steam|fix|crack|win|pc|x64|19\d\d|20\d\d|co-?op|online)[^)]*\)/gi,
    " "
  );
  // Retirer les suffixes après un tiret/pipe/plus indiquant version ou pack
  s = s.replace(
    /(?:\s[-–—|+/]\s|\s)(?:v\d+(?:\.\d+)*[a-z0-9._-]*|build\s*\d+|update\s*\d+|all\s+dlcs?|bonus\s+content|multi\d+|fitgirl\s*repack|dodi\s*repack|elamigos|steamrip|pre-?installed|online-?fix|portable|repack|free\s+download).*$/i,
    " "
  );

  // Fusionner les acronymes à points (ex: "R.E.P.O." -> "REPO", "S.T.A.L.K.E.R." -> "STALKER", "L.A." -> "LA")
  s = s.replace(/\b(?:[a-z]\.){2,}[a-z]?\.?/gi, (m) => m.replace(/\./g, ""));

  s = s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  const rawTokens = s.split(/\s+/).filter(Boolean);
  const convertedTokens = rawTokens.map((tok, idx) => {
    // Convertit les chiffres romains (sauf en tout premier mot pour éviter "V" seul)
    if (idx > 0 && ROMAN_TO_ARABIC[tok]) {
      return ROMAN_TO_ARABIC[tok];
    }
    return tok;
  });

  const clean = convertedTokens.join(" ");
  const significant = convertedTokens.filter(
    (t) => t.length > 1 || /^\d+$/.test(t)
  );
  const tokens = Array.from(
    new Set(significant.filter((t) => !STOP_WORDS.has(t)))
  );
  const finalTokens =
    tokens.length > 0
      ? tokens
      : significant.length > 0
        ? significant
        : convertedTokens;
  const numbers = convertedTokens.filter((t) => /^\d+$/.test(t));

  return { clean, tokens: finalTokens, numbers };
}

function safeIsoDate(raw?: string): string {
  if (!raw) return new Date(0).toISOString();
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return new Date(0).toISOString();
  return d.toISOString();
}

export function indexHydraManifest(
  sourceId: string,
  sourceNameOverride: string | undefined,
  raw: unknown
): {
  sourceName: string;
  entries: IndexedReleaseRecord[];
  protocols: ReleaseProtocol[];
} {
  const manifest = validateHydraManifest(raw);
  const sourceName = sourceNameOverride?.trim() || manifest.name;
  const entries: IndexedReleaseRecord[] = [];
  const protocolsSet = new Set<ReleaseProtocol>();

  for (let i = 0; i < manifest.downloads.length; i++) {
    const dl = manifest.downloads[i];
    const { bytes, label } = parseFileSize(dl.fileSize);
    const meta = extractReleaseMetadata(dl.title, dl.uris);
    const norm = normalizeGameTitle(dl.title);
    if (!norm.clean) continue;

    for (const u of dl.uris) {
      protocolsSet.add(detectUriProtocol(u));
    }

    entries.push({
      id: `${sourceId}:${i}`,
      sourceId,
      sourceName,
      title: dl.title,
      normalizedTitle: norm.clean,
      tokens: norm.tokens,
      fileSizeBytes: bytes,
      fileSizeLabel: label,
      uploadDate: safeIsoDate(dl.uploadDate),
      protocol: meta.protocol,
      uri: sortPreferredUris(dl.uris)[0] ?? dl.uris[0],
      uris: sortPreferredUris(dl.uris),
      hosters: meta.hosters,
      version: meta.version,
      repackGroup: meta.repackGroup,
      edition: meta.edition,
      languages: meta.languages,
      archiveType: meta.archiveType,
    });
  }

  return {
    sourceName,
    entries,
    protocols: Array.from(protocolsSet),
  };
}

export function buildTokenIndex(
  buckets: Array<{ sourceId: string; entries: IndexedReleaseRecord[] }>
): TokenIndex {
  const byToken = new Map<string, IndexedReleaseRecord[]>();
  const byExact = new Map<string, IndexedReleaseRecord[]>();

  for (const bucket of buckets) {
    for (const rec of bucket.entries) {
      let exactList = byExact.get(rec.normalizedTitle);
      if (!exactList) {
        exactList = [];
        byExact.set(rec.normalizedTitle, exactList);
      }
      exactList.push(rec);

      for (const tok of rec.tokens) {
        let list = byToken.get(tok);
        if (!list) {
          list = [];
          byToken.set(tok, list);
        }
        list.push(rec);
      }
    }
  }

  return { byToken, byExact };
}

function hasBonusNoise(candidateTitleLower: string, queryLower: string): boolean {
  for (const kw of BONUS_CONTENT_TOKENS) {
    if (candidateTitleLower.includes(kw) && !queryLower.includes(kw)) {
      return true;
    }
  }
  return false;
}

function numbersConflict(queryNums: string[], candNums: string[]): boolean {
  // Si le jeu recherché a des nombres (ex: "cyberpunk 2077", "witcher 3", "hades 2"),
  // le candidat doit contenir tous ces nombres.
  for (const n of queryNums) {
    if (!candNums.includes(n)) return true;
  }
  // Si le jeu recherché n'a PAS de petit numéro de suite (1..15), rejeter un candidat qui en a un
  // (évite que "Hades" matche "Hades II" ou "Portal" matche "Portal 2").
  for (const cn of candNums) {
    if (!queryNums.includes(cn)) {
      const val = Number(cn);
      if (val >= 2 && val <= 15) return true;
    }
  }
  return false;
}

export function matchReleasesForGame(
  gameTitle: string,
  index: TokenIndex,
  enabledSourceIds: Set<string>,
  options?: { limit?: number; hasActiveDebrid?: boolean }
): GameRelease[] {
  const limit = options?.limit ?? 40;
  const hasActiveDebrid = options?.hasActiveDebrid ?? false;
  const qNorm = normalizeGameTitle(gameTitle);
  if (!qNorm.clean || qNorm.tokens.length === 0) return [];

  const queryLower = gameTitle.toLowerCase();
  const candidates = new Set<IndexedReleaseRecord>();

  // 1. Candidats exacts
  const exactHits = index.byExact.get(qNorm.clean);
  if (exactHits) {
    for (const rec of exactHits) {
      if (enabledSourceIds.has(rec.sourceId)) candidates.add(rec);
    }
  }

  // 2. Candidats par intersection / token le plus rare
  const tokenLists = qNorm.tokens
    .map((t) => index.byToken.get(t) ?? [])
    .sort((a, b) => a.length - b.length);

  if (tokenLists.length > 0 && tokenLists[0].length > 0) {
    // Prend le token le plus sélectif (et le 2e si peu de tokens)
    const primary = tokenLists[0];
    for (const rec of primary) {
      if (enabledSourceIds.has(rec.sourceId)) candidates.add(rec);
    }
    if (tokenLists.length > 1 && primary.length < 25) {
      for (const rec of tokenLists[1]) {
        if (enabledSourceIds.has(rec.sourceId)) candidates.add(rec);
      }
    }
  }

  const qTokenSet = new Set(qNorm.tokens);
  const scored: Array<{ rec: IndexedReleaseRecord; score: number; confidence: "exact" | "high" | "fuzzy" }> = [];

  for (const rec of candidates) {
    const candTitleLower = rec.title.toLowerCase();
    if (hasBonusNoise(candTitleLower, queryLower)) continue;

    const candNums = rec.normalizedTitle
      .split(" ")
      .filter((t) => /^\d+$/.test(t));
    if (numbersConflict(qNorm.numbers, candNums)) continue;

    let score = 0;
    let confidence: "exact" | "high" | "fuzzy" = "fuzzy";

    if (rec.normalizedTitle === qNorm.clean) {
      score = 100;
      confidence = "exact";
    } else if (
      rec.normalizedTitle.startsWith(`${qNorm.clean} `) &&
      rec.normalizedTitle.length <= qNorm.clean.length + 34
    ) {
      score = 92;
      confidence = "high";
    } else {
      let overlap = 0;
      for (const t of qTokenSet) {
        if (rec.tokens.includes(t)) overlap++;
      }
      if (overlap === 0) continue;

      const recall = overlap / qTokenSet.size;
      const precision = overlap / Math.max(1, rec.tokens.length);
      const dice = (2 * overlap) / (qTokenSet.size + Math.max(1, rec.tokens.length));

      // Exige une très bonne couverture des tokens du jeu recherché
      if (qTokenSet.size === 1) {
        if (recall < 1 || precision < 0.5) continue;
        score = Math.round(70 + precision * 20);
        confidence = precision >= 0.75 ? "high" : "fuzzy";
      } else {
        if (recall < 0.8 || dice < 0.62) continue;
        score = Math.round(dice * 92);
        confidence = score >= 84 ? "high" : "fuzzy";
      }
    }

    if (score >= 70) {
      scored.push({ rec, score, confidence });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const dateDiff =
      new Date(b.rec.uploadDate).getTime() - new Date(a.rec.uploadDate).getTime();
    if (dateDiff !== 0) return dateDiff;
    return b.rec.uris.length - a.rec.uris.length;
  });

  return scored.slice(0, limit).map(({ rec, score, confidence }) => {
    const hasMagnet = rec.uris.some((u) => detectUriProtocol(u) === "torrent");
    const cachedDebrid = hasActiveDebrid && hasMagnet;
    return {
      id: rec.id,
      sourceId: rec.sourceId,
      sourceName: rec.sourceName,
      title: rec.title,
      fileSizeBytes: rec.fileSizeBytes,
      fileSizeLabel: rec.fileSizeLabel,
      uploadDate: rec.uploadDate,
      protocol: cachedDebrid ? "debrid" : rec.protocol,
      uri: rec.uri,
      uris: rec.uris,
      hosters: rec.hosters,
      version: rec.version,
      repackGroup: rec.repackGroup,
      edition: rec.edition,
      languages: rec.languages,
      archiveType: rec.archiveType,
      cachedDebrid,
      matchScore: score,
      matchConfidence: confidence,
    };
  });
}

/**
 * Version ultra-rapide pour le catalogue : renvoie uniquement les noms uniques
 * des sources qui possèdent au moins une release correspondante, sans tri ni allocation lourde.
 */
export function matchSourceNamesForGame(
  gameTitle: string,
  index: TokenIndex,
  enabledSourceIds: Set<string>
): string[] {
  if (enabledSourceIds.size === 0) return [];
  const qNorm = normalizeGameTitle(gameTitle);
  if (!qNorm.clean || qNorm.tokens.length === 0) return [];

  const queryLower = gameTitle.toLowerCase();
  const matchedSources = new Map<string, string>();
  const targetCount = enabledSourceIds.size;

  const tryRecord = (rec: IndexedReleaseRecord): boolean => {
    if (!enabledSourceIds.has(rec.sourceId) || matchedSources.has(rec.sourceId)) {
      return false;
    }
    const candTitleLower = rec.title.toLowerCase();
    if (hasBonusNoise(candTitleLower, queryLower)) return false;

    const candNums = rec.normalizedTitle
      .split(" ")
      .filter((t) => /^\d+$/.test(t));
    if (numbersConflict(qNorm.numbers, candNums)) return false;

    let ok = false;
    if (rec.normalizedTitle === qNorm.clean) {
      ok = true;
    } else if (
      rec.normalizedTitle.startsWith(`${qNorm.clean} `) &&
      rec.normalizedTitle.length <= qNorm.clean.length + 34
    ) {
      ok = true;
    } else {
      let overlap = 0;
      for (const t of qNorm.tokens) {
        if (rec.tokens.includes(t)) overlap++;
      }
      if (overlap > 0) {
        const recall = overlap / qNorm.tokens.length;
        const precision = overlap / Math.max(1, rec.tokens.length);
        const dice = (2 * overlap) / (qNorm.tokens.length + Math.max(1, rec.tokens.length));
        if (qNorm.tokens.length === 1) {
          ok = recall >= 1 && precision >= 0.5;
        } else {
          ok = recall >= 0.8 && dice >= 0.62 && Math.round(dice * 92) >= 70;
        }
      }
    }

    if (ok) {
      matchedSources.set(rec.sourceId, rec.sourceName);
      return matchedSources.size >= targetCount;
    }
    return false;
  };

  const exactHits = index.byExact.get(qNorm.clean);
  if (exactHits) {
    for (const rec of exactHits) {
      if (tryRecord(rec)) return Array.from(matchedSources.values());
    }
  }

  const tokenLists = qNorm.tokens
    .map((t) => index.byToken.get(t) ?? [])
    .sort((a, b) => a.length - b.length);

  if (tokenLists.length > 0 && tokenLists[0].length > 0) {
    const primary = tokenLists[0];
    for (const rec of primary) {
      if (tryRecord(rec)) return Array.from(matchedSources.values());
    }
    if (tokenLists.length > 1 && primary.length < 25) {
      for (const rec of tokenLists[1]) {
        if (tryRecord(rec)) return Array.from(matchedSources.values());
      }
    }
  }

  return Array.from(matchedSources.values());
}

export function searchIndexedReleases(
  query: string,
  buckets: Array<{ sourceId: string; entries: IndexedReleaseRecord[] }>,
  options?: { sourceId?: string; enabledSourceIds?: Set<string>; limit?: number }
): IndexedReleaseRecord[] {
  const limit = options?.limit ?? 30;
  const q = query.trim().toLowerCase();
  const out: IndexedReleaseRecord[] = [];

  for (const bucket of buckets) {
    if (options?.sourceId && bucket.sourceId !== options.sourceId) continue;
    if (options?.enabledSourceIds && !options.enabledSourceIds.has(bucket.sourceId)) {
      continue;
    }
    for (const rec of bucket.entries) {
      if (!q || rec.title.toLowerCase().includes(q) || rec.normalizedTitle.includes(q)) {
        out.push(rec);
        if (out.length >= limit) return out;
      }
    }
  }
  return out;
}
