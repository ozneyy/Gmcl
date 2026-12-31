import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { isTauri } from "@/services/tauriBridge";

export type UpdateStatus =
  | "idle"
  | "checking"
  | "upToDate"
  | "available"
  | "downloading"
  | "installing"
  | "error";

const AUTO_CHECK_STORAGE_KEY = "gmcl_update_auto_check";

export const RELEASES_PAGE_URL = "https://github.com/ozneyy/Gmcl/releases";

let pendingUpdateHandle: Update | null = null;

function readAutoCheckPref(): boolean {
  if (typeof window === "undefined") return true;
  const raw = localStorage.getItem(AUTO_CHECK_STORAGE_KEY);
  return raw === null ? true : raw === "true";
}

function formatUpdateError(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err.trim()) return err;
  return "Erreur inconnue lors de la vérification.";
}

interface CheckOptions {
  silent?: boolean;
  openModalOnAvailable?: boolean;
}

interface UpdateStoreState {
  status: UpdateStatus;
  currentVersion: string;
  availableVersion: string | null;
  releaseNotes: string | null;
  releaseDate: string | null;
  downloadedBytes: number;
  totalBytes: number;
  progressPct: number;
  lastCheckedAt: number | null;
  error: string | null;
  autoCheck: boolean;
  modalOpen: boolean;

  initVersion: () => Promise<void>;
  checkForUpdate: (options?: CheckOptions) => Promise<void>;
  downloadAndInstall: () => Promise<void>;
  openModal: () => void;
  closeModal: () => void;
  setAutoCheck: (enabled: boolean) => void;
}

export const useUpdateStore = create<UpdateStoreState>((set, get) => ({
  status: "idle",
  currentVersion: "1.0.0",
  availableVersion: null,
  releaseNotes: null,
  releaseDate: null,
  downloadedBytes: 0,
  totalBytes: 0,
  progressPct: 0,
  lastCheckedAt: null,
  error: null,
  autoCheck: readAutoCheckPref(),
  modalOpen: false,

  initVersion: async () => {
    if (!isTauri()) return;
    try {
      const version = await getVersion();
      if (version) set({ currentVersion: version });
    } catch {
      // Fallback conservé
    }
  },

  checkForUpdate: async (options) => {
    const silent = options?.silent ?? false;
    const openModalOnAvailable = options?.openModalOnAvailable ?? false;

    const currentStatus = get().status;
    if (
      currentStatus === "checking" ||
      currentStatus === "downloading" ||
      currentStatus === "installing"
    ) {
      if (!silent) set({ modalOpen: true });
      return;
    }

    if (!isTauri()) {
      set({
        status: "upToDate",
        lastCheckedAt: Date.now(),
        error: null,
        modalOpen: silent ? get().modalOpen : true,
      });
      return;
    }

    set({
      status: "checking",
      error: null,
      modalOpen: silent ? get().modalOpen : true,
    });

    try {
      const update = await check();
      const now = Date.now();

      if (update) {
        if (pendingUpdateHandle && pendingUpdateHandle !== update) {
          void pendingUpdateHandle.close().catch(() => {});
        }
        pendingUpdateHandle = update;
        set({
          status: "available",
          availableVersion: update.version,
          releaseNotes: update.body ?? null,
          releaseDate: update.date ?? null,
          downloadedBytes: 0,
          totalBytes: 0,
          progressPct: 0,
          lastCheckedAt: now,
          error: null,
          modalOpen: openModalOnAvailable || !silent ? true : get().modalOpen,
        });
      } else {
        pendingUpdateHandle = null;
        set({
          status: "upToDate",
          availableVersion: null,
          releaseNotes: null,
          releaseDate: null,
          lastCheckedAt: now,
          error: null,
        });
      }
    } catch (err) {
      const msg = formatUpdateError(err);
      if (silent) {
        // Ne pas perturber l'utilisateur au démarrage (hors ligne ou aucune release publiée)
        set({
          status: get().availableVersion ? "available" : "idle",
          lastCheckedAt: Date.now(),
        });
        return;
      }
      set({
        status: "error",
        error: msg,
        lastCheckedAt: Date.now(),
      });
    }
  },

  downloadAndInstall: async () => {
    const update = pendingUpdateHandle;
    if (!update) {
      await get().checkForUpdate({ silent: false, openModalOnAvailable: true });
      return;
    }

    set({
      status: "downloading",
      downloadedBytes: 0,
      totalBytes: 0,
      progressPct: 0,
      error: null,
    });

    try {
      let downloaded = 0;
      let total = 0;

      await update.downloadAndInstall((event) => {
        if (event.event === "Started") {
          total = event.data.contentLength ?? 0;
          set({ totalBytes: total, downloadedBytes: 0, progressPct: 0 });
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          const pct =
            total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : 0;
          set({
            downloadedBytes: downloaded,
            totalBytes: total,
            progressPct: pct,
          });
        } else if (event.event === "Finished") {
          set({
            status: "installing",
            progressPct: 100,
          });
        }
      });

      set({ status: "installing", progressPct: 100 });
      await invoke("prepare_for_update").catch(() => {});
      await relaunch();
    } catch (err) {
      set({
        status: "error",
        error: formatUpdateError(err),
      });
    }
  },

  openModal: () => set({ modalOpen: true }),

  closeModal: () => {
    if (get().status === "installing") return;
    set({ modalOpen: false });
  },

  setAutoCheck: (enabled: boolean) => {
    if (typeof window !== "undefined") {
      localStorage.setItem(AUTO_CHECK_STORAGE_KEY, String(enabled));
    }
    set({ autoCheck: enabled });
  },
}));
