/** Pure helpers shared by the local Monaco editor binding and its unit tests. */

/** Maps a project file path to the Monaco language id used for editing. */
export function inferLanguage(path: string): string {
  if (path.endsWith(".json")) return "json";
  if (path.endsWith(".ts")) return "typescript";
  if (path.endsWith(".js")) return "javascript";
  return "plaintext";
}

/**
 * Builds a unique model URI per project + file so models never leak across projects or
 * collide with files that share the same path in a different project.
 */
export function buildModelUri(projectId: string, path: string): string {
  const project = encodeURIComponent(projectId || "project");
  const file = path
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `inmemory://studio/${project}/${file}`;
}
