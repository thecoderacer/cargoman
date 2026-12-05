import { openUrl } from "@tauri-apps/plugin-opener";

/** Open a URL in the user's default browser (Tauri opener), with a fallback. */
export async function openExternal(url: string) {
  try {
    await openUrl(url);
  } catch {
    window.open(url, "_blank", "noopener");
  }
}
