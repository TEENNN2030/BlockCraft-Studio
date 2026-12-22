export const languageFile = /^(RP|BP)\/texts\/.+\.lang$/i;

export function itemNameKey(identifier: string) {
  return `item.${identifier}.name`;
}

export function displayNameValue(component: unknown) {
  if (typeof component === "string") return component;
  if (
    component &&
    typeof component === "object" &&
    "value" in component &&
    typeof component.value === "string"
  )
    return component.value;
  return undefined;
}

/** Keep whitespace, translator comments and existing line endings intact. */
export function languageEntry(line: string) {
  const match = line.match(/^([ \t]*)([^#=\s]+)([ \t]*=[ \t]*)(.*)$/);
  if (!match) return;
  const [, indent, key, separator, raw] = match;
  if (!key || raw === undefined) return;
  const comment = raw.match(/[ \t]*##.*$/)?.[0] ?? "";
  return {
    key,
    prefix: `${indent}${key}${separator}`,
    value: raw.slice(0, raw.length - comment.length),
    comment,
  };
}

export function readTranslation(text: string | undefined, key: string) {
  if (!text) return;
  for (const line of text.split(/\r?\n/)) {
    const entry = languageEntry(line);
    if (entry?.key === key) return entry.value;
  }
}

export function writeTranslation(text: string, key: string, value: string) {
  const lines = text.split(/(\r?\n)/);
  for (let i = 0; i < lines.length; i += 2) {
    const entry = languageEntry(lines[i] ?? "");
    if (entry?.key !== key) continue;
    lines[i] = `${entry.prefix}${value}${entry.comment}`;
    return lines.join("");
  }
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  return `${text}${text && !text.endsWith("\n") ? eol : ""}${key}=${value}${eol}`;
}
