import type { Language } from "./i18n";

export type AiErrorKind =
  | "missing_key"
  | "invalid_key"
  | "quota_exceeded"
  | "rate_limited"
  | "model_not_found"
  | "vision_unsupported"
  | "network_error"
  | "timeout"
  | "other";

export interface DescribedAiError {
  kind: AiErrorKind;
  title: string;
  hint: string;
  detail: string;
  action: "settings" | "retry" | "none";
}

export function openAiSettings() {
  window.dispatchEvent(new CustomEvent("wandesk:open-settings", { detail: { page: "account" } }));
}

export function describeAiError(raw: string, lang: Language): DescribedAiError {
  const zh = lang.startsWith("zh");
  const text = String(raw || "").trim();
  const codeMatch = text.match(/^\[([a-z_]+)\]\s*(.*)$/s);
  const code = codeMatch?.[1] || "";
  const detail = (codeMatch?.[2] || text).trim();
  const lower = text.toLowerCase();

  if (
    code === "missing_key" ||
    /未配置 api key|configure your local byok|api key.*required|missing_key/i.test(lower)
  ) {
    return {
      kind: "missing_key",
      title: zh ? "尚未配置 API Key" : "API Key not configured",
      hint: zh
        ? "请前往「设置 → AI 模型」填写服务商地址、模型 ID 和 API Key（支持 OpenAI、Claude、DeepSeek、Ollama 等）。"
        : "Open Settings → AI Model to enter your endpoint, model ID, and API key (OpenAI, Claude, DeepSeek, Ollama, etc.).",
      detail,
      action: "settings",
    };
  }

  if (
    code === "invalid_key" ||
    /invalid[_\s-]?api[_\s-]?key|incorrect api key|unauthorized|invalid x-api-key|http 401|http 403/i.test(
      lower,
    )
  ) {
    return {
      kind: "invalid_key",
      title: zh ? "API Key 无效或已失效" : "Invalid or expired API key",
      hint: zh
        ? "服务商拒绝了当前密钥（401/403）。请检查是否复制完整、是否已吊销，或是否与当前服务商地址匹配。"
        : "The provider rejected your key (401/403). Check for typos, revoked keys, or endpoint mismatch in Settings.",
      detail,
      action: "settings",
    };
  }

  if (
    code === "quota_exceeded" ||
    /insufficient[_\s-]?quota|credit balance|insufficient[_\s-]?balance|payment required|exceeded your current quota|http 402|out of credits/i.test(
      lower,
    )
  ) {
    return {
      kind: "quota_exceeded",
      title: zh ? "API 额度已耗尽或余额不足" : "API quota or balance exhausted",
      hint: zh
        ? "当前密钥在服务商处的额度已用完。请前往对应服务商后台充值，或到设置中更换其他可用 Key。"
        : "Your provider account has run out of credits/quota. Top up with your provider or switch to another key in Settings.",
      detail,
      action: "settings",
    };
  }

  if (code === "rate_limited" || /rate[_\s-]?limit|too many requests|http 429/i.test(lower)) {
    return {
      kind: "rate_limited",
      title: zh ? "请求过于频繁（触发限流）" : "Rate limit reached",
      hint: zh
        ? "服务商返回 429 限流，请稍等几秒后重试，或在设置中切换更高配额的模型。"
        : "Your provider returned HTTP 429. Wait a few seconds and retry, or switch models in Settings.",
      detail,
      action: "retry",
    };
  }

  if (
    code === "model_not_found" ||
    /model[_\s-]?not[_\s-]?found|does not exist|no such model|unknown model|http 404/i.test(lower)
  ) {
    return {
      kind: "model_not_found",
      title: zh ? "模型 ID 不存在或无权限访问" : "Model not found or unavailable",
      hint: zh
        ? "请检查「设置 → AI 模型」中的 Model ID 拼写是否正确，以及当前 API Key 是否有该模型的调用权限。"
        : "Verify the Model ID spelling in Settings and make sure your API key has access to this model.",
      detail,
      action: "settings",
    };
  }

  if (
    code === "vision_unsupported" ||
    (/image|vision|multimodal|input_image/i.test(lower) && /not support|invalid|cannot/i.test(lower))
  ) {
    return {
      kind: "vision_unsupported",
      title: zh ? "当前模型不支持视觉识图" : "Current model does not support vision",
      hint: zh
        ? "桌面视觉助理需要支持图片输入的多模态模型（如 GPT-6 / Claude 5.5 / Gemini 4 / DeepSeek V4.1），请到设置切换模型。"
        : "Desktop Vision Assistant requires a multimodal model (e.g. GPT-6, Claude 5.5, Gemini 4, or DeepSeek V4.1). Switch models in Settings.",
      detail,
      action: "settings",
    };
  }

  if (code === "timeout" || /timeout|timed out|响应超时|http 504/i.test(lower)) {
    return {
      kind: "timeout",
      title: zh ? "模型服务响应超时" : "Model request timed out",
      hint: zh
        ? "等待模型返回超过时限，请检查网络/代理连接，或稍后重试。"
        : "The model provider took too long to respond. Check your network/proxy and try again.",
      detail,
      action: "retry",
    };
  }

  if (
    code === "network_error" ||
    /无法连接|fetch failed|econnrefused|enotfound|econnreset|network error/i.test(lower)
  ) {
    return {
      kind: "network_error",
      title: zh ? "无法连接到模型服务地址" : "Cannot reach model endpoint",
      hint: zh
        ? "请检查网络连接、系统代理设置，或确认「设置 → AI 模型」中的 URL 是否正确（如使用 Ollama 请先启动本地服务）。"
        : "Check your internet/proxy connection and verify the Endpoint URL in Settings (for Ollama, ensure it is running locally).",
      detail,
      action: "settings",
    };
  }

  return {
    kind: "other",
    title: zh ? "AI 请求失败" : "AI request failed",
    hint: detail || (zh ? "请检查模型配置或稍后重试。" : "Check your model settings or try again."),
    detail,
    action: "retry",
  };
}
