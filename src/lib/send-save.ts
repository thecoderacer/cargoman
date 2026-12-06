import { toast } from "sonner";
import { useTabs, type RequestDraft } from "@/store/tabs";
import { useData } from "@/store/data";
import { useUi } from "@/store/ui";
import { api } from "@/lib/tauri";
import { sanitizeJsonc } from "@/lib/jsonc";
import type { HttpRequestInput } from "@/lib/types";

function bodyContent(draft: RequestDraft) {
  const body = draft.body;
  if (body.body_type === "json") return body.raw;
  if (body.body_type === "form") return JSON.stringify(body.form_fields);
  return "";
}

export async function sendDraft(draft: RequestDraft) {
  if (!draft.url.trim()) {
    toast.warning("Enter a request URL first");
    return;
  }
  useTabs.getState().setSending(draft.tabId, true);
  try {
    // JSONC body: strip comments + trailing commas right before sending, so
    // the editor keeps its comments but the backend receives valid JSON.
    const body =
      draft.body.body_type === "json"
        ? { ...draft.body, raw: sanitizeJsonc(draft.body.raw) }
        : draft.body;
    const input: HttpRequestInput = {
      method: draft.method,
      url: draft.url,
      headers: draft.headers,
      query_params: draft.queryParams,
      body,
      auth: draft.auth,
      environment_id: useData.getState().activeEnvironmentId,
      timeout_ms: 30000,
      verify_ssl: draft.verifySsl,
    };
    const resp = await api.executeHttpRequest(input);
    useTabs.getState().setResponse(draft.tabId, resp);
  } catch (e) {
    useTabs.getState().setResponse(draft.tabId, {
      status_code: null,
      status_text: "",
      headers: [],
      body: "",
      pretty_body: "",
      size_bytes: 0,
      duration_ms: 0,
      error: String(e),
      missing_variables: [],
    });
  } finally {
    useTabs.getState().setSending(draft.tabId, false);
    useData.getState().refreshHistory().catch(() => {});
  }
}

export async function saveDraft(draft: RequestDraft): Promise<boolean> {
  if (draft.requestId) {
    try {
      await api.updateRequest({
        id: draft.requestId,
        name: draft.name,
        method: draft.method,
        url: draft.url,
        queryParamsJson: JSON.stringify(draft.queryParams),
        headersJson: JSON.stringify(draft.headers),
        bodyType: draft.body.body_type,
        bodyContent: bodyContent(draft),
        authJson: JSON.stringify(draft.auth),
      });
      useTabs.getState().setClean(draft.tabId);
      await useData.getState().refreshCollections();
      toast.success("Request saved");
      return true;
    } catch (e) {
      toast.error(String(e));
      return false;
    }
  } else {
    useUi.getState().requestSaveAs(draft);
    return false;
  }
}
