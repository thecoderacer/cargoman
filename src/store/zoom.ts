import { create } from "zustand";
import { toast } from "sonner";
import { getCurrentWebview } from "@tauri-apps/api/webview";

const STORAGE_KEY = "cargoman_zoom_level";
const MIN = 0.75;
const MAX = 1.5;
const STEP = 0.1;

function readStored(): number {
  try {
    const v = Number.parseFloat(localStorage.getItem(STORAGE_KEY) ?? "1");
    if (Number.isFinite(v) && v >= MIN && v <= MAX) return v;
  } catch {
    /* ignore */
  }
  return 1;
}

function clamp(z: number): number {
  return Math.round(Math.min(MAX, Math.max(MIN, z)) * 100) / 100;
}

function applyZoom(z: number) {
  try {
    void getCurrentWebview().setZoom(z);
  } catch {
    // Fallback for plain-web dev (no Tauri webview).
    (document.documentElement.style as unknown as { zoom?: string }).zoom = String(z);
  }
}

interface ZoomState {
  zoomLevel: number;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  setZoom: (z: number, opts?: { silent?: boolean }) => void;
  init: () => void;
}

export const useZoom = create<ZoomState>((set, get) => ({
  zoomLevel: readStored(),

  zoomIn: () => get().setZoom(clamp(get().zoomLevel + STEP)),
  zoomOut: () => get().setZoom(clamp(get().zoomLevel - STEP)),
  resetZoom: () => get().setZoom(1),

  setZoom: (z, opts) => {
    const next = clamp(z);
    if (next === get().zoomLevel) return;
    try {
      localStorage.setItem(STORAGE_KEY, String(next));
    } catch {
      /* ignore */
    }
    applyZoom(next);
    set({ zoomLevel: next });
    if (!opts?.silent) {
      // Fixed id so rapid zooming updates the same toast instead of stacking.
      toast(`Zoom: ${Math.round(next * 100)}%`, { id: "zoom-level", duration: 1200 });
    }
  },

  init: () => applyZoom(get().zoomLevel),
}));
