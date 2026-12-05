import { useMemo } from "react";
import { useData } from "@/store/data";
import { buildVariableMap, parseVariables } from "@/lib/variables";

/**
 * Merged global + active-environment variable map (environment wins), memoized
 * so unrelated re-renders keep a stable reference (important for CodeMirror
 * extension memoization).
 */
export function useVariables(): Record<string, string> {
  const environments = useData((s) => s.environments);
  const activeEnvironmentId = useData((s) => s.activeEnvironmentId);

  return useMemo(() => {
    const global = environments.find((e) => e.is_global);
    const active = activeEnvironmentId
      ? environments.find((e) => e.id === activeEnvironmentId)
      : undefined;
    return buildVariableMap(
      parseVariables(global?.variables_json),
      parseVariables(active?.variables_json),
    );
  }, [environments, activeEnvironmentId]);
}
