import { Fragment, useMemo } from "react";
import { cn } from "@/lib/utils";

const JSON_TOKEN =
  /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(true|false|null)/g;

function highlightJsonLine(line: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let last = 0;
  let key = 0;
  JSON_TOKEN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = JSON_TOKEN.exec(line))) {
    if (m.index > last) {
      nodes.push(<Fragment key={key++}>{line.slice(last, m.index)}</Fragment>);
    }
    if (m[1] !== undefined) {
      const isKey = m[2] !== undefined;
      nodes.push(
        <span key={key++} className={isKey ? "text-syntax-key" : "text-syntax-string"}>
          {m[1]}
        </span>,
      );
      if (m[2] !== undefined) {
        nodes.push(
          <span key={key++} className="text-muted-foreground">
            {m[2]}
          </span>,
        );
      }
    } else if (m[3] !== undefined) {
      nodes.push(
        <span key={key++} className="text-syntax-number">
          {m[3]}
        </span>,
      );
    } else if (m[4] !== undefined) {
      nodes.push(
        <span key={key++} className="text-syntax-boolean">
          {m[4]}
        </span>,
      );
    }
    last = JSON_TOKEN.lastIndex;
  }
  if (last < line.length) {
    nodes.push(<Fragment key={key++}>{line.slice(last)}</Fragment>);
  }
  return nodes;
}

export function CodeView({ text, highlight }: { text: string; highlight?: boolean }) {
  const lines = useMemo(() => (text.length ? text.split("\n") : []), [text]);
  if (lines.length === 0) {
    return <div className="p-4 text-xs text-muted-foreground">Empty response</div>;
  }
  return (
    <div className="select-text overflow-auto font-mono text-xs leading-5">
      {lines.map((line, i) => (
        <div key={i} className={cn("flex", i % 2 === 0 && "bg-foreground/[0.02]")}>
          <span className="w-12 shrink-0 select-none border-r border-border pr-3 text-right text-muted-foreground">
            {i + 1}
          </span>
          <pre className="whitespace-pre pl-3">{highlight ? highlightJsonLine(line) : line}</pre>
        </div>
      ))}
    </div>
  );
}
