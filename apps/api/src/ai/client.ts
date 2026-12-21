import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { readAiConfig } from "./config.js";

type ResponseItem = { type?: string; call_id?: string };

// AI SDK 4 omits strict:false and drops reasoning items when replaying tool calls.
// Retain each turn's original output only for this generation, with storage disabled.
function responsesFetch(): typeof fetch {
  const turns = new Map<string, ResponseItem[]>();
  return async (url, init) => {
    const body = JSON.parse(String(init?.body)) as {
      input: ResponseItem[];
      tools?: { type: string; strict?: boolean }[];
      temperature?: number;
      store?: boolean;
      include?: string[];
    };
    for (const tool of body.tools ?? []) {
      if (tool.type === "function") tool.strict = false;
    }
    delete body.temperature;
    body.store = false;
    body.include = ["reasoning.encrypted_content"];
    body.input = body.input.flatMap((item) =>
      item.type === "function_call" && item.call_id ? (turns.get(item.call_id) ?? [item]) : [item],
    );
    const response = await fetch(url, { ...init, body: JSON.stringify(body) });
    if (response.ok) {
      const { output } = (await response.clone().json()) as { output?: ResponseItem[] };
      let reasoning: ResponseItem[] = [];
      for (const item of output ?? []) {
        if (item.type === "reasoning") reasoning.push(item);
        if (item.type === "function_call" && item.call_id) {
          turns.set(item.call_id, [...reasoning, item]);
          reasoning = [];
        }
      }
    }
    return response;
  };
}

export function getAiModel() {
  const { baseURL, apiKey, model, format } = readAiConfig();
  if (!apiKey) {
    throw new Error("请在项目根目录的 ai.config.json 中填写 apiKey。");
  }

  const endpoint = baseURL.replace(/\/+$/, "").replace(/\/(responses|chat\/completions)$/, "");
  const options = { baseURL: endpoint, apiKey };
  if (format === "responses") {
    return createOpenAI({ ...options, fetch: responsesFetch() }).responses(model);
  }

  return createOpenAICompatible({ name: "team-relay", ...options }).chatModel(model);
}
