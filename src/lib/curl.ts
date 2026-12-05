import { useTabs } from "@/store/tabs";
import type { ParsedCurl } from "./types";

/** Apply a parsed cURL command into a new tab or the active tab. */
export function applyCurl(p: ParsedCurl, asNewTab: boolean) {
  const partial = {
    name: p.url || "Imported Request",
    method: p.method,
    url: p.url,
    queryParams: p.query_params,
    headers: p.headers,
    body: p.body,
    auth: p.auth,
    verifySsl: p.verify_ssl,
  };
  if (asNewTab) {
    useTabs.getState().openDraft(partial);
  } else {
    useTabs.getState().updateActive(partial);
  }
}
