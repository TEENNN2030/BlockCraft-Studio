import type { VfsEntry, VfsSnapshot } from "@mc-studio/bedrock";
import { diffLines } from "diff";
import { ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";

export function changedPaths(before: VfsSnapshot, after: VfsSnapshot) {
  const paths = new Set([...Object.keys(before.files), ...Object.keys(after.files)]);
  return [...paths]
    .filter((path) => {
      const a = before.files[path];
      const b = after.files[path];
      if (!a || !b) return true;
      return a.kind === "text"
        ? b.kind !== "text" || a.content !== b.content
        : b.kind !== "binary" || a.base64 !== b.base64;
    })
    .sort();
}

function FilePreview({ path, entry }: { path: string; entry?: VfsEntry }) {
  if (!entry) return <span>无此文件</span>;
  if (entry.kind === "text")
    return <pre className="max-h-80 overflow-auto p-2">{entry.content}</pre>;
  if (/\.png$/i.test(path))
    return (
      <img
        className="size-24 object-contain [image-rendering:pixelated]"
        src={"data:image/png;base64," + entry.base64}
        alt={path}
      />
    );
  return (
    <span>二进制文件 · {Math.floor((entry.base64.replace(/=+$/, "").length * 3) / 4)} 字节</span>
  );
}

function TextChanges({ before, after }: { before: string; after: string }) {
  const chunks = useMemo(
    () => diffLines(before, after, { maxEditLength: 1000, timeout: 300 }),
    [before, after],
  );
  if (!chunks)
    return (
      <div className="grid gap-3 p-3 sm:grid-cols-2">
        <div className="min-w-0">
          修改前<pre className="max-h-80 overflow-auto">{before}</pre>
        </div>
        <div className="min-w-0">
          修改后<pre className="max-h-80 overflow-auto">{after}</pre>
        </div>
      </div>
    );
  return (
    <pre className="max-h-96 overflow-auto py-2 leading-5">
      {chunks.map((part, index) => {
        const sign = part.added ? "+" : part.removed ? "−" : " ";
        const color = part.added
          ? "bg-emerald-400/10 text-emerald-200"
          : part.removed
            ? "bg-red-400/10 text-red-200"
            : "text-zinc-400";
        const lines = part.value.replace(/\n$/, "").split("\n");
        if (sign === " " && lines.length > 8)
          lines.splice(3, lines.length - 6, `… 省略 ${lines.length - 6} 行相同内容 …`);
        return (
          <span key={index} className={"block w-max min-w-full px-3 " + color}>
            {sign} {lines.join("\n" + sign + " ")}
          </span>
        );
      })}
    </pre>
  );
}

export function SnapshotDiff({
  before,
  after,
  paths,
}: { before: VfsSnapshot; after: VfsSnapshot; paths: string[] }) {
  const [expanded, setExpanded] = useState(paths[0]);
  if (!paths.length) return <p className="text-zinc-400">文件内容相同。</p>;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400">
        <span>{paths.length} 个文件变动</span>
        <span className="text-red-300">− 修改前</span>
        <span className="text-emerald-300">+ 修改后</span>
      </div>
      {paths.map((path) => {
        const a = before.files[path];
        const b = after.files[path];
        const open = expanded === path;
        return (
          <div
            key={path}
            className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950/60"
          >
            <button
              className="flex w-full items-center gap-2 p-3 text-left text-xs hover:bg-zinc-800"
              type="button"
              aria-expanded={open}
              onClick={() => setExpanded(open ? undefined : path)}
            >
              <ChevronRight size={15} className={open ? "shrink-0 rotate-90" : "shrink-0"} />
              <span
                className={`shrink-0 ${!a ? "text-emerald-300" : !b ? "text-red-300" : "text-sky-300"}`}
              >
                {!a ? "新增" : !b ? "删除" : "修改"}
              </span>
              <code className="break-all">{path}</code>
            </button>
            {open && (
              <div className="border-t border-zinc-800 text-xs">
                {a?.kind !== "binary" && b?.kind !== "binary" ? (
                  <TextChanges before={a?.content ?? ""} after={b?.content ?? ""} />
                ) : (
                  <div className="grid grid-cols-2 gap-2 p-3">
                    <div className="min-w-0">
                      <p className="mb-2 text-zinc-400">修改前</p>
                      <FilePreview path={path} entry={a} />
                    </div>
                    <div className="min-w-0">
                      <p className="mb-2 text-zinc-400">修改后</p>
                      <FilePreview path={path} entry={b} />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
