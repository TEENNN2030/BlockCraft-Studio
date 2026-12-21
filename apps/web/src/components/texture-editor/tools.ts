export type ToolId = "pencil" | "erase" | "fill" | "sample";

export const TOOL_LABELS: Record<ToolId, string> = {
  pencil: "画笔",
  erase: "橡皮擦",
  fill: "填充",
  sample: "取色器",
};
