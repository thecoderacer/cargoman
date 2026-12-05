import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { uid } from "@/lib/format";
import { segmentVariables } from "@/lib/variables";
import type { KeyValue } from "@/lib/types";
import { HighlightedInput } from "./HighlightedInput";

export function KeyValueEditor({
  items,
  onChange,
  vars,
  keyPlaceholder = "Key",
  valuePlaceholder = "Value",
  addLabel = "Add row",
}: {
  items: KeyValue[];
  onChange: (items: KeyValue[]) => void;
  vars?: Record<string, string>;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  addLabel?: string;
}) {
  const update = (id: string, patch: Partial<KeyValue>) =>
    onChange(items.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  const remove = (id: string) => onChange(items.filter((i) => i.id !== id));
  const add = () =>
    onChange([...items, { id: uid(), key: "", value: "", enabled: true }]);

  return (
    <div className="flex flex-col gap-1">
      <div className="grid grid-cols-[24px_1fr_1fr_28px] gap-1 px-2 py-1 text-[11px] uppercase tracking-wide text-muted-foreground">
        <span />
        <span>{keyPlaceholder}</span>
        <span>{valuePlaceholder}</span>
        <span />
      </div>
      {items.map((kv) => (
        <div key={kv.id} className="grid grid-cols-[24px_1fr_1fr_28px] items-center gap-1">
          <Checkbox
            checked={kv.enabled}
            onCheckedChange={(c) => update(kv.id, { enabled: !!c })}
            className="justify-self-center"
          />
          <Input
            value={kv.key}
            onChange={(e) => update(kv.id, { key: e.target.value })}
            placeholder={keyPlaceholder}
            className="h-7 bg-elevated font-mono text-xs"
          />
          {vars ? (
            <HighlightedInput
              value={kv.value}
              onChange={(v) => update(kv.id, { value: v })}
              segments={segmentVariables(kv.value, vars)}
              placeholder={valuePlaceholder}
              className="h-7 rounded-md border border-input bg-elevated focus-within:border-primary"
              textClassName="px-3 py-1 font-mono text-xs"
            />
          ) : (
            <Input
              value={kv.value}
              onChange={(e) => update(kv.id, { value: e.target.value })}
              placeholder={valuePlaceholder}
              className="h-7 bg-elevated font-mono text-xs"
            />
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={() => remove(kv.id)}
          >
            <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        </div>
      ))}
      <Button
        variant="ghost"
        size="sm"
        className="self-start text-xs text-muted-foreground"
        onClick={add}
      >
        <Plus className="mr-1 h-3.5 w-3.5" />
        {addLabel}
      </Button>
    </div>
  );
}
