import { create } from "zustand";
import { toast } from "sonner";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

type Status = "idle" | "checking" | "available" | "up-to-date" | "downloading";

interface UpdaterState {
  update: Update | null;
  status: Status;
  /** Download progress 0–100, only meaningful while `status === "downloading"`. */
  progress: number;
  modalOpen: boolean;
  error: string | null;
  /** Set once per session so the "Ready for update" toast never fires twice. */
  updateToastShown: boolean;

  setModalOpen: (open: boolean) => void;
  checkForUpdates: (opts?: { silent?: boolean }) => Promise<void>;
  downloadAndInstall: () => Promise<void>;
}

export const useUpdater = create<UpdaterState>((set, get) => ({
  update: null,
  status: "idle",
  progress: 0,
  modalOpen: false,
  error: null,
  updateToastShown: false,

  setModalOpen: (open) => set({ modalOpen: open }),

  checkForUpdates: async (opts) => {
    const silent = opts?.silent ?? false;
    const { status } = get();
    if (status === "checking" || status === "downloading") return;

    set({ status: "checking", error: null });
    try {
      const update = await check();
      if (update) {
        set({ update, status: "available", progress: 0 });
        // Notify once per session; the header badge stays as the persistent indicator.
        if (!get().updateToastShown) {
          set({ updateToastShown: true });
          toast("Ready for update", {
            description: `Cargoman v${update.version} is ready to install`,
            action: {
              label: "Update & Restart",
              onClick: () => get().downloadAndInstall(),
            },
            duration: 15000,
          });
        }
        if (!silent) set({ modalOpen: true });
      } else {
        set({ update: null, status: "up-to-date" });
        if (!silent) toast.success("You're on the latest version");
      }
    } catch (e) {
      // Offline, missing latest.json, or a bad signature — fail quietly on startup.
      set({ status: "idle", error: String(e) });
      if (!silent) toast.error(`Update check failed: ${String(e)}`);
    }
  },

  downloadAndInstall: async () => {
    const update = get().update;
    if (!update || get().status === "downloading") return;
    set({ status: "downloading", progress: 0, error: null });

    const toastId = toast.loading("Downloading update…");
    try {
      let total: number | undefined;
      let downloaded = 0;
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") {
          total = event.data.contentLength;
          downloaded = 0;
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          if (total) {
            const pct = Math.min(100, Math.round((downloaded / total) * 100));
            set({ progress: pct });
            toast.loading(`Downloading update… ${pct}%`, { id: toastId });
          }
        } else if (event.event === "Finished") {
          set({ progress: 100 });
          toast.loading("Installing update…", { id: toastId });
        }
      });
      toast.success("Update installed — relaunching", { id: toastId });
      await relaunch();
    } catch (e) {
      set({ status: "available", error: String(e) });
      toast.error(`Update failed: ${String(e)}`, { id: toastId });
    }
  },
}));
