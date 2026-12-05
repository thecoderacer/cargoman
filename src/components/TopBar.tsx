import { CircleHelp, Globe, Monitor, Moon, Settings2, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { KbdShortcut } from "./KbdShortcut";
import { useData } from "@/store/data";
import { useTheme } from "@/store/theme";
import { useUi } from "@/store/ui";
import { useUpdater } from "@/store/updater";
import { EnvironmentManager } from "./EnvironmentManager";

function ThemeSwitcher() {
  const preference = useTheme((s) => s.preference);
  const setPreference = useTheme((s) => s.setPreference);
  const Icon = preference === "light" ? Sun : preference === "dark" ? Moon : Monitor;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" className="h-7 w-7" title="Theme">
          <Icon className="h-3.5 w-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => setPreference("light")}>
          <Sun className="mr-2 h-4 w-4" /> Light
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => setPreference("dark")}>
          <Moon className="mr-2 h-4 w-4" /> Dark
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => setPreference("system")}>
          <Monitor className="mr-2 h-4 w-4" /> System
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function TopBar() {
  const environments = useData((s) => s.environments);
  const activeEnvironmentId = useData((s) => s.activeEnvironmentId);
  const setActiveEnvironment = useData((s) => s.setActiveEnvironment);
  const envManagerOpen = useUi((s) => s.envManagerOpen);
  const setEnvManagerOpen = useUi((s) => s.setEnvManagerOpen);
  const setShortcutsOpen = useUi((s) => s.setShortcutsOpen);
  const update = useUpdater((s) => s.update);
  const updateStatus = useUpdater((s) => s.status);
  const setUpdateModalOpen = useUpdater((s) => s.setModalOpen);

  const userEnvs = environments.filter((e) => !e.is_global);

  return (
    <header className="flex h-11 shrink-0 items-center border-b border-border bg-background">
      <div
        className="h-full w-[250px] shrink-0 border-r border-border"
        data-tauri-drag-region
      />
      <div className="flex flex-1 items-center justify-end gap-2 px-3">
        <Globe className="h-3.5 w-3.5 text-muted-foreground" />
        <Select
          value={activeEnvironmentId ?? "none"}
          onValueChange={(v) => {
            if (v === "__manage__") {
              setEnvManagerOpen(true);
              return;
            }
            setActiveEnvironment(v === "none" ? null : v);
          }}
        >
          <SelectTrigger size="sm" className="h-7 w-44 text-xs">
            <SelectValue placeholder="No Environment" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">No Environment</SelectItem>
            {userEnvs.map((e) => (
              <SelectItem key={e.id} value={e.id}>
                {e.name}
              </SelectItem>
            ))}
            <SelectSeparator />
            <SelectItem value="__manage__">
              <Settings2 className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
              Manage Environments…
              <KbdShortcut keys={["⌘", "⇧", "E"]} className="ml-auto" />
            </SelectItem>
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          size="icon"
          className="h-7 w-7"
          title="Keyboard Shortcuts"
          onClick={() => setShortcutsOpen(true)}
        >
          <CircleHelp className="h-3.5 w-3.5" />
        </Button>
        <ThemeSwitcher />
        {update && updateStatus === "available" && (
          <button
            onClick={() => setUpdateModalOpen(true)}
            className="flex items-center gap-1.5 rounded-full border border-border bg-elevated px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-accent"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Update v{update.version}
          </button>
        )}
      </div>
      <EnvironmentManager open={envManagerOpen} onOpenChange={setEnvManagerOpen} />
    </header>
  );
}
