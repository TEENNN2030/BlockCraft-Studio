import { type Node, parseTree } from "jsonc-parser";
import type { VirtualFileSystem } from "./vfs.js";

/** Edit only the indexed string tokens. In particular, never reserialize unrelated
 * imported values (including numeric literals outside JS's safe integer range). */
export class ReferenceEdits {
  private readonly changes = new Map<string, Map<string, { before: string; after: string }>>();

  add(path: string, pointer: string, before: string, after: string) {
    if (before === after) return;
    const file = this.changes.get(path) ?? new Map();
    if (file.has(pointer) && file.get(pointer)?.after !== after)
      throw new Error(`重复修改 ${path} ${pointer}`);
    file.set(pointer, { before, after });
    this.changes.set(path, file);
  }

  apply(vfs: VirtualFileSystem) {
    const updates = new Map<string, string>();
    for (const [path, file] of this.changes) {
      const entry = vfs.getEntry(path);
      if (entry?.kind !== "text") throw new Error(`无法编辑 ${path}`);
      let text = entry.content;
      const root = parseTree(text);
      const edits = [];
      for (const [pointer, { before, after }] of file) {
        let node: Node | undefined = root;
        for (const segment of pointer.slice(1).split("/")) {
          const key = segment.replace(/~1/g, "/").replace(/~0/g, "~");
          if (node?.type === "array") node = node.children?.[Number(key)];
          else {
            const props: Node[] =
              node?.children?.filter((p) => p.children?.[0]?.value === key) ?? [];
            if (props.length !== 1) throw new Error(`字段缺失或重复：${path} ${pointer}`);
            node = props[0]?.children?.[1];
          }
        }
        if (node?.type !== "string" || node.value !== before)
          throw new Error(`引用已变化：${path} ${pointer}`);
        edits.push({
          offset: node.offset,
          end: node.offset + node.length,
          value: JSON.stringify(after),
        });
      }
      for (const edit of edits.sort((a, b) => b.offset - a.offset)) {
        text = text.slice(0, edit.offset) + edit.value + text.slice(edit.end);
      }
      updates.set(path, text);
    }
    for (const [path, text] of updates) vfs.writeText(path, text);
    return [...updates.keys()];
  }
}
