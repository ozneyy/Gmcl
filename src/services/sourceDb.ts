import type { DownloadSource, IndexedReleaseRecord } from "@/types/gmcl";

const DB_NAME = "gmcl_sources_v1";
const DB_VERSION = 1;
const STORE_SOURCES = "sources";
const STORE_ENTRIES = "entries";

interface StoredEntriesBucket {
  sourceId: string;
  entries: IndexedReleaseRecord[];
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB non disponible dans cet environnement"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SOURCES)) {
        db.createObjectStore(STORE_SOURCES, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_ENTRIES)) {
        db.createObjectStore(STORE_ENTRIES, { keyPath: "sourceId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Erreur ouverture IndexedDB"));
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Erreur transaction IndexedDB"));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Erreur transaction IndexedDB"));
    tx.onabort = () => reject(tx.error ?? new Error("Transaction IndexedDB annulée"));
  });
}

export async function dbGetAllSources(): Promise<DownloadSource[]> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_SOURCES, "readonly");
    const store = tx.objectStore(STORE_SOURCES);
    return await reqToPromise(store.getAll() as IDBRequest<DownloadSource[]>);
  } catch {
    return [];
  }
}

export async function dbSaveSource(source: DownloadSource): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_SOURCES, "readwrite");
    tx.objectStore(STORE_SOURCES).put(source);
    await txDone(tx);
  } catch {
    // Ignore storage failures silently in restricted browsing modes
  }
}

export async function dbSaveSourcesBatch(sources: DownloadSource[]): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_SOURCES, "readwrite");
    const store = tx.objectStore(STORE_SOURCES);
    for (const s of sources) {
      store.put(s);
    }
    await txDone(tx);
  } catch {
    // Ignore
  }
}

export async function dbDeleteSource(sourceId: string): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction([STORE_SOURCES, STORE_ENTRIES], "readwrite");
    tx.objectStore(STORE_SOURCES).delete(sourceId);
    tx.objectStore(STORE_ENTRIES).delete(sourceId);
    await txDone(tx);
  } catch {
    // Ignore
  }
}

export async function dbSaveSourceEntries(
  sourceId: string,
  entries: IndexedReleaseRecord[]
): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_ENTRIES, "readwrite");
    const bucket: StoredEntriesBucket = { sourceId, entries };
    tx.objectStore(STORE_ENTRIES).put(bucket);
    await txDone(tx);
  } catch {
    // Ignore
  }
}

export async function dbGetSourceEntries(
  sourceId: string
): Promise<IndexedReleaseRecord[]> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_ENTRIES, "readonly");
    const bucket = await reqToPromise(
      tx.objectStore(STORE_ENTRIES).get(sourceId) as IDBRequest<
        StoredEntriesBucket | undefined
      >
    );
    return bucket?.entries ?? [];
  } catch {
    return [];
  }
}

export async function dbGetAllEntriesBuckets(): Promise<
  Array<{ sourceId: string; entries: IndexedReleaseRecord[] }>
> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_ENTRIES, "readonly");
    const buckets = await reqToPromise(
      tx.objectStore(STORE_ENTRIES).getAll() as IDBRequest<StoredEntriesBucket[]>
    );
    return buckets ?? [];
  } catch {
    return [];
  }
}
