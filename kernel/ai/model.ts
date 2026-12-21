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

type Delta = (text: string) => void;

export async function infer(
  prompt: string,
  system = "",
  tools: any[] = [],
  images: string[] = [],
  c = config(),
  delta?: Delta,
  signal?: AbortSignal,
) {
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
  if (chat || claude) {
    const content: any[] = [{ type: "text", text: prompt }];
    for (const img of images)
      content.push(
        claude
          ? {
              type: "image",
              source: {
                type: "base64",
                media_type: img.split(";")[0].slice(5),
                data: img.split(",")[1],
              },
            }
          : { type: "image_url", image_url: { url: img } },
      );
    body.messages = [{ role: "user", content }];
    if (claude) {
      body.max_tokens = c.max_output_tokens;
      if (system) body.system = system;
    } else if (system) body.messages.unshift({ role: "system", content: system });
    if (tools.length)
      body.tools = tools.map(({ name, description, parameters }) =>
        claude
          ? { name, description, input_schema: parameters }
          : { type: "function", function: { name, description, parameters } },
      );
  } else {
    body.instructions = system;
    body.max_output_tokens = c.max_output_tokens;
    body.tools = tools;
    body.input = [
      {
        role: "user",
        content: [
          { type: "input_text", text: prompt },
          ...images.map((image_url) => ({ type: "input_image", image_url })),
        ],
      },
    ];
  }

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
    const classified = classifyProviderError(res.status, rawMsg, images.length > 0);
    fail(classified.status, `[${classified.code}] ${classified.message}`, classified.code);
  }

  let text = "",
    id = "",
    calls: any[] = [];
  const add = (s: string) => {
    if (s) {
      text += s;
      delta?.(s);
    }
  };
  function parse(d: any) {
    if (d.error || d.type === "response.failed") {
      const errMsg = d.error?.message || d.response?.error?.message || "Provider error";
      const classified = classifyProviderError(502, errMsg, images.length > 0);
      fail(classified.status, `[${classified.code}] ${classified.message}`, classified.code);
    }
    const m = d.choices?.[0]?.delta || d.choices?.[0]?.message;
    if (m) {
      add(m.content);
      for (const [i, t] of (m.tool_calls || []).entries()) {
        const k = t.index ?? i;
        const call = (calls[k] ??= { arguments: "" });
        call.name = t.function.name || call.name;
        call.arguments += t.function.arguments || "";
      }
    }
    if (d.type === "response.output_text.delta") add(d.delta);
    if (d.type === "response.completed") {
      d = d.response;
      calls = [];
    }
    if (d.id) id = d.id;
    if (d.type === "content_block_start" && d.content_block.type === "tool_use")
      calls[d.index] = { name: d.content_block.name, arguments: "" };
    if (d.delta?.partial_json) calls[d.index].arguments += d.delta.partial_json;
    if (d.delta?.text) add(d.delta.text);
    const read = !text;
    for (const o of d.output || d.content || []) {
      if (o.type === "function_call") calls.push(o);
      if (o.type === "tool_use") calls.push({ name: o.name, arguments: JSON.stringify(o.input) });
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
  calls = calls.filter(Boolean);
  if (!text && !calls.length) fail(502, "Empty model response", "provider_error");
  return { text, calls, id };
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
