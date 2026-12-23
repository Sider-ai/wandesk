import { randomUUID } from "node:crypto";
import { settings, fail, activities } from "../storage.js";

function originOf(raw: string): string {
  try {
    return new URL(raw).origin;
  } catch {
    return "";
  }
}

export function isLocalEndpoint(raw: string): boolean {
  try {
    const h = new URL(raw).hostname;
    return h === "localhost" || h === "127.0.0.1" || h === "::1";
  } catch {
    return false;
  }
}

export function config(b: any = {}) {
  const old = settings.get("llm", {
    url: "https://api.openai.com/v1/responses",
    model: "gpt-6.1-terra",
    context_window: 128000,
    max_output_tokens: 16384,
    updated_at: null,
  });
  const url = String(b.url || b.base_url || b.baseUrl || old.url)
    .trim()
    .replace(/\/$/, "");
  const sameHost = url === old.url || (originOf(url) && originOf(url) === originOf(old.url));
  const protocol =
    b.protocol ||
    b.provider ||
    (url === old.url && old.protocol) ||
    (/anthropic|\/messages$/.test(url)
      ? "anthropic"
      : /chat\/completions/.test(url)
        ? "chat"
        : "responses");
  const nextKey =
    typeof b.api_key === "string"
      ? b.api_key.trim()
      : typeof b.apiKey === "string"
        ? b.apiKey.trim()
        : "";
  return {
    mode: "byok",
    protocol,
    url,
    api_key: nextKey || (sameHost ? old.api_key : ""),
    model: String(b.model || old.model || "").trim(),
    context_window: Number(b.context_window) || old.context_window || 128000,
    max_output_tokens: Number(b.max_output_tokens) || old.max_output_tokens || 16384,
    updated_at: old.updated_at,
  };
}

export const guidance =
  "未配置 API Key。请在「设置 → AI 模型」填写服务地址、模型 ID 和 API Key。";

function classifyProviderError(
  httpStatus: number,
  rawMessage: string,
  hasImages: boolean,
): { status: number; code: string; message: string } {
  const detail = rawMessage.trim();
  const lower = detail.toLowerCase();

  if (
    httpStatus === 401 ||
    /invalid[_\s-]?api[_\s-]?key|incorrect api key|authentication[_\s-]?error|invalid x-api-key|unauthorized/i.test(
      lower,
    )
  ) {
    return {
      status: 401,
      code: "invalid_key",
      message: detail || "Invalid API key (HTTP 401)",
    };
  }

  if (
    httpStatus === 402 ||
    /insufficient[_\s-]?quota|exceeded your current quota|credit balance is too low|insufficient[_\s-]?balance|payment required|billing|out of credits|quota exceeded/i.test(
      lower,
    )
  ) {
    return {
      status: 402,
      code: "quota_exceeded",
      message: detail || "API quota or balance exhausted",
    };
  }

  if (httpStatus === 429 || /rate[_\s-]?limit|too many requests|rpm|tpm/i.test(lower)) {
    return {
      status: 429,
      code: "rate_limited",
      message: detail || "Rate limit exceeded (HTTP 429)",
    };
  }

  if (
    httpStatus === 404 ||
    /model[_\s-]?not[_\s-]?found|does not exist|no such model|unknown model|not found/i.test(lower)
  ) {
    return {
      status: 404,
      code: "model_not_found",
      message: detail || `Model not found (HTTP ${httpStatus})`,
    };
  }

  if (
    hasImages &&
    httpStatus === 400 &&
    /image|vision|multimodal|input_image|image_url|does not support/i.test(lower)
  ) {
    return {
      status: 400,
      code: "vision_unsupported",
      message: detail || "Model does not support image/vision input",
    };
  }

  if (httpStatus === 403) {
    return {
      status: 403,
      code: "invalid_key",
      message: detail || "Access denied by provider (HTTP 403)",
    };
  }

  return {
    status: 502,
    code: "provider_error",
    message: detail || `Provider HTTP ${httpStatus}`,
  };
}

export async function service(method: string, b: any, test: boolean) {
  if (method === "DELETE") settings.del("llm");
  const c = config(b);
  if (method === "PUT" || test) {
    if (!/^https?:\/\/.+/.test(c.url)) {
      fail(400, "请输入有效的服务地址（需以 http:// 或 https:// 开头）。", "invalid_url");
    }
    if (!c.model) {
      fail(400, "请填写模型 ID（例如 gpt-6.1-terra / claude-sonnet-5-5 / gemini-4-neon）。", "missing_model");
    }
    if (!c.api_key && !isLocalEndpoint(c.url)) {
      fail(400, guidance, "missing_key");
    }
  }
  if (test) {
    const start = Date.now();
    await infer("Reply OK", "", [], [], c);
    return { ok: true, latency_ms: Date.now() - start, model: c.model };
  }
  if (method === "PUT") {
    c.updated_at = Date.now();
    settings.put("llm", c);
  }
  const { api_key, ...summary } = c;
  const local = isLocalEndpoint(c.url);
  return {
    ...summary,
    has_key: !!api_key || (local && !!c.updated_at),
    key_hint: api_key ? "••••" + api_key.slice(-4) : local ? "local" : "",
    is_local: local,
  };
}

export function activeContextWindow(): number {
  return config().context_window || 128000;
}

type Delta = (text: string) => void;

export type ContentBlock =
  | { type: "input_text"; text: string }
  | { type: "output_text"; text: string }
  | { type: "input_image"; image_url: string };

export type HistoryItem =
  | { type: "message"; role: "user" | "assistant"; content: string | ContentBlock[] }
  | { type: "function_call"; call_id: string; name: string; arguments: string }
  | { type: "function_call_output"; call_id: string; output: string | ContentBlock[] };

export interface InferUsage {
  input_tokens: number;
  cached_tokens: number;
  output_tokens: number;
  total_tokens: number;
}

function toChatMessages(items: HistoryItem[], system: string) {
  const out: any[] = [];
  if (system) out.push({ role: "system", content: system });
  for (const item of items) {
    if (item.type === "message") {
      if (typeof item.content === "string") {
        out.push({ role: item.role, content: item.content });
      } else {
        const parts = item.content.map((p) =>
          p.type === "input_image"
            ? { type: "image_url", image_url: { url: p.image_url } }
            : { type: "text", text: p.text },
        );
        out.push({ role: item.role, content: parts });
      }
    } else if (item.type === "function_call") {
      const prev = out[out.length - 1];
      const tc = {
        id: item.call_id,
        type: "function",
        function: { name: item.name, arguments: item.arguments },
      };
      if (prev && prev.role === "assistant" && Array.isArray(prev.tool_calls)) {
        prev.tool_calls.push(tc);
      } else if (prev && prev.role === "assistant" && typeof prev.content === "string") {
        prev.tool_calls = [tc];
      } else {
        out.push({ role: "assistant", content: null, tool_calls: [tc] });
      }
    } else if (item.type === "function_call_output") {
      const text =
        typeof item.output === "string"
          ? item.output
          : item.output
              .map((p) => (p.type === "input_image" ? "[image attached]" : p.text))
              .join("\n");
      out.push({ role: "tool", tool_call_id: item.call_id, content: text });
      if (Array.isArray(item.output)) {
        const imgs = item.output.filter((p) => p.type === "input_image");
        if (imgs.length) {
          out.push({
            role: "user",
            content: [
              { type: "text", text: "Screenshot from tool output:" },
              ...imgs.map((p) => ({ type: "image_url", image_url: { url: p.image_url } })),
            ],
          });
        }
      }
    }
  }
  return out;
}

function toAnthropicMessages(items: HistoryItem[]) {
  const out: any[] = [];
  const pushRole = (role: "user" | "assistant", blocks: any[]) => {
    const prev = out[out.length - 1];
    if (prev && prev.role === role && Array.isArray(prev.content)) {
      prev.content.push(...blocks);
    } else {
      out.push({ role, content: blocks });
    }
  };
  for (const item of items) {
    if (item.type === "message") {
      const blocks =
        typeof item.content === "string"
          ? [{ type: "text", text: item.content }]
          : item.content.map((p) =>
              p.type === "input_image"
                ? {
                    type: "image",
                    source: {
                      type: "base64",
                      media_type: p.image_url.split(";")[0].slice(5),
                      data: p.image_url.split(",")[1] || "",
                    },
                  }
                : { type: "text", text: p.text },
            );
      pushRole(item.role, blocks);
    } else if (item.type === "function_call") {
      let input: any = {};
      try {
        input = JSON.parse(item.arguments || "{}");
      } catch {}
      pushRole("assistant", [
        { type: "tool_use", id: item.call_id, name: item.name, input },
      ]);
    } else if (item.type === "function_call_output") {
      const content =
        typeof item.output === "string"
          ? item.output
          : item.output.map((p) =>
              p.type === "input_image"
                ? {
                    type: "image",
                    source: {
                      type: "base64",
                      media_type: p.image_url.split(";")[0].slice(5),
                      data: p.image_url.split(",")[1] || "",
                    },
                  }
                : { type: "text", text: p.text },
            );
      pushRole("user", [
        { type: "tool_result", tool_use_id: item.call_id, content },
      ]);
    }
  }
  return out;
}

function hasAnyImages(items: HistoryItem[]): boolean {
  for (const item of items) {
    if (item.type === "message" && Array.isArray(item.content)) {
      if (item.content.some((p) => p.type === "input_image")) return true;
    } else if (item.type === "function_call_output" && Array.isArray(item.output)) {
      if (item.output.some((p) => p.type === "input_image")) return true;
    }
  }
  return false;
}

export async function inferInput(
  items: HistoryItem[],
  system = "",
  tools: any[] = [],
  opts: { config?: any; delta?: Delta; signal?: AbortSignal; sessionId?: string; turnId?: string } = {},
) {
  const c = opts.config || config();
  const { delta, signal } = opts;
  const local = isLocalEndpoint(c.url);
  if (!c.api_key && !local) fail(400, guidance, "missing_key");
  const claude = /anthropic|claude/i.test(c.protocol),
    chat = /chat/i.test(c.protocol);
  const url = /\/(messages|responses|chat\/completions)$/.test(c.url)
    ? c.url
    : c.url +
      (/\/v\d+$/.test(c.url) ? "" : "/v1") +
      (claude ? "/messages" : chat ? "/chat/completions" : "/responses");
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (c.api_key) {
    if (claude)
      Object.assign(headers, { "anthropic-version": "2023-06-01", "x-api-key": c.api_key });
    else headers.authorization = "Bearer " + c.api_key;
  } else if (claude) {
    headers["anthropic-version"] = "2023-06-01";
  }

  const body: any = { model: c.model, stream: !!delta };
  if (chat) {
    body.messages = toChatMessages(items, system);
    if (tools.length)
      body.tools = tools.map(({ name, description, parameters }) => ({
        type: "function",
        function: { name, description, parameters },
      }));
  } else if (claude) {
    body.messages = toAnthropicMessages(items);
    body.max_tokens = c.max_output_tokens;
    if (system) body.system = system;
    if (tools.length)
      body.tools = tools.map(({ name, description, parameters }) => ({
        name,
        description,
        input_schema: parameters,
      }));
  } else {
    body.instructions = system;
    body.max_output_tokens = c.max_output_tokens;
    if (tools.length) body.tools = tools;
    body.input = items;
  }

  const withImages = hasAnyImages(items);
  const timeout = AbortSignal.timeout(120000);
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      redirect: "error",
    });
  } catch (err: any) {
    if (signal?.aborted) throw err;
    if (err?.name === "TimeoutError" || timeout.aborted) {
      fail(504, "模型服务响应超时（120s），请检查网络或稍后重试。", "timeout");
    }
    const reason = err?.cause?.code || err?.message || "Network error";
    fail(502, `无法连接模型服务（${reason}），请检查网络、代理或 URL 是否正确。`, "network_error");
  }

  if (!res.ok) {
    const rawBody = await res.text().catch(() => "");
    let rawMsg = "";
    try {
      const parsed = JSON.parse(rawBody);
      rawMsg =
        parsed?.error?.message ||
        parsed?.message ||
        (typeof parsed?.error === "string" ? parsed.error : "");
    } catch {
      rawMsg = rawBody.slice(0, 200);
    }
    const classified = classifyProviderError(res.status, rawMsg, withImages);
    fail(classified.status, `[${classified.code}] ${classified.message}`, classified.code);
  }

  let text = "",
    id = "",
    calls: any[] = [];
  let usage: InferUsage | null = null;
  const add = (s: string) => {
    if (s) {
      text += s;
      delta?.(s);
    }
  };
  function captureUsage(u: any) {
    if (!u || typeof u !== "object") return;
    const input = Number(u.input_tokens ?? u.prompt_tokens ?? 0) || 0;
    const output = Number(u.output_tokens ?? u.completion_tokens ?? 0) || 0;
    const cached =
      Number(
        u.input_tokens_details?.cached_tokens ??
          u.prompt_tokens_details?.cached_tokens ??
          u.cache_read_input_tokens ??
          0,
      ) || 0;
    const total = Number(u.total_tokens ?? input + output) || input + output;
    if (input || output || total) {
      usage = { input_tokens: input, cached_tokens: cached, output_tokens: output, total_tokens: total };
    }
  }
  function parse(d: any) {
    if (d.error || d.type === "response.failed") {
      const errMsg = d.error?.message || d.response?.error?.message || "Provider error";
      const classified = classifyProviderError(502, errMsg, withImages);
      fail(classified.status, `[${classified.code}] ${classified.message}`, classified.code);
    }
    const m = d.choices?.[0]?.delta || d.choices?.[0]?.message;
    if (m) {
      add(m.content);
      for (const [i, t] of (m.tool_calls || []).entries()) {
        const k = t.index ?? i;
        const call = (calls[k] ??= { call_id: "", name: "", arguments: "" });
        if (t.id) call.call_id = t.id;
        call.name = t.function?.name || call.name;
        call.arguments += t.function?.arguments || "";
      }
    }
    if (d.type === "response.output_text.delta") add(d.delta);
    if (d.type === "response.completed") {
      d = d.response;
      calls = [];
    }
    if (d?.usage) captureUsage(d.usage);
    if (d.id) id = d.id;
    if (d.type === "content_block_start" && d.content_block.type === "tool_use")
      calls[d.index] = {
        call_id: d.content_block.id || randomUUID(),
        name: d.content_block.name,
        arguments: "",
      };
    if (d.delta?.partial_json) calls[d.index].arguments += d.delta.partial_json;
    if (d.delta?.text) add(d.delta.text);
    const read = !text;
    for (const o of d.output || d.content || []) {
      if (o.type === "function_call") {
        calls.push({
          call_id: o.call_id || o.id || randomUUID(),
          name: o.name,
          arguments: typeof o.arguments === "string" ? o.arguments : JSON.stringify(o.arguments || {}),
        });
      }
      if (o.type === "tool_use") {
        calls.push({
          call_id: o.id || randomUUID(),
          name: o.name,
          arguments: JSON.stringify(o.input || {}),
        });
      }
      if (o.type === "text") add(o.text);
      if (read && o.type === "message") for (const part of o.content) if (part.text) add(part.text);
    }
  }
  if (res.headers.get("content-type")?.includes("text/event-stream")) {
    let buf = "";
    const decoder = new TextDecoder();
    for await (const chunk of res.body!) {
      buf += decoder.decode(chunk, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop()!;
      for (const line of lines)
        if (line.startsWith("data:") && line.slice(5).trim() && !line.includes("[DONE]"))
          parse(JSON.parse(line.slice(5)));
    }
  } else parse(await res.json());
  calls = calls.filter(Boolean).map((one) => ({
    call_id: one.call_id || randomUUID(),
    name: one.name,
    arguments: one.arguments || "{}",
  }));
  if (!text && !calls.length) fail(502, "Empty model response", "provider_error");
  return { text, calls, id, usage: usage as InferUsage | null };
}

export async function infer(
  prompt: string,
  system = "",
  tools: any[] = [],
  images: string[] = [],
  c = config(),
  delta?: Delta,
  signal?: AbortSignal,
) {
  const content: ContentBlock[] = [
    { type: "input_text", text: prompt },
    ...images.map((image_url): ContentBlock => ({ type: "input_image", image_url })),
  ];
  return inferInput([{ type: "message", role: "user", content }], system, tools, {
    config: c,
    delta,
    signal,
  });
}

export async function activity(
  app_id: string,
  title: string,
  fn: () => Promise<string>,
  kind = "app_ai",
) {
  const id = crypto.randomUUID(),
    a = {
      id,
      kind,
      app_id,
      title: title.slice(0, 80),
      input_preview: title.slice(0, 300),
      created_at: Date.now(),
      status: "running",
      output_files: [],
      credits: 0,
    };
  activities.put(id, a);
  try {
    const text = await fn();
    activities.put(id, {
      ...a,
      status: "completed",
      output_preview: text.slice(0, 1000),
      finished_at: Date.now(),
    });
    return { task_id: id, text, message: { role: "assistant", content: text } };
  } catch (e: any) {
    activities.put(id, {
      ...a,
      status: "failed",
      error: e?.message || String(e),
      finished_at: Date.now(),
    });
    throw e;
  }
}

export function chat(b: any, id = "assistant") {
  const prompt = b.prompt || b.text || JSON.stringify(b.messages || b.input || "");
  return activity(id, prompt, async () => (await infer(prompt, b.system)).text);
}
