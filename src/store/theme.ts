import { create } from "zustand";
import { getCurrentWindow } from "@tauri-apps/api/window";

export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "cargorust.theme";

function systemPrefersDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function resolve(pref: ThemePreference): ResolvedTheme {
  return pref === "system" ? (systemPrefersDark() ? "dark" : "light") : pref;
}

function readStored(): ThemePreference {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === "light" || v === "dark" || v === "system") return v;
  } catch {
    /* ignore */
  }
  return "system";
}

function applyDom(resolved: ResolvedTheme) {
  document.documentElement.classList.toggle("dark", resolved === "dark");
}

async function applyWindow(pref: ThemePreference) {
  try {
    await getCurrentWindow().setTheme(pref === "system" ? null : pref);
  } catch {
    /* not running under Tauri */
  }
}

let mediaQuery: MediaQueryList | null = null;

function ensureSystemListener() {
  if (mediaQuery) return;
  mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
  mediaQuery.addEventListener("change", () => {
    if (useTheme.getState().preference !== "system") return;
    const resolved = resolve("system");
    applyDom(resolved);
    useTheme.setState({ resolved });
  });
}

interface ThemeState {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  setPreference: (pref: ThemePreference) => void;
  init: () => void;
}

export const useTheme = create<ThemeState>((set) => ({
  preference: "system",
  resolved: "dark",

  setPreference: (pref) => {
    try {
      localStorage.setItem(STORAGE_KEY, pref);
    } catch {
      /* ignore */
    }
    const resolved = resolve(pref);
    applyDom(resolved);
    applyWindow(pref);
    set({ preference: pref, resolved });
  },

  init: () => {
    ensureSystemListener();
    const pref = readStored();
    const resolved = resolve(pref);
    applyDom(resolved);
    applyWindow(pref);
    set({ preference: pref, resolved });
  },
}));
