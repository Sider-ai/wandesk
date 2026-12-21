import { useCallback, useEffect, useState } from "react";
import { servicesApi, type LlmProviderSummary } from "../../lib/api";
import { describeAiError } from "../../lib/aiErrors";
import { t, type Language } from "../../lib/i18n";

interface ProviderPreset {
  id: string;
  label: string;
  url: string;
  model: string;
  context: number;
  maxOutput: number;
  local?: boolean;
  visionOk: boolean;
  models: string[];
}

const PRESETS: ProviderPreset[] = [
  {
    id: "openai",
    label: "OpenAI",
    url: "https://api.openai.com/v1/responses",
    model: "gpt-6.1-terra",
    context: 1048576,
    maxOutput: 16384,
    visionOk: true,
    models: ["gpt-6.3-astra", "gpt-6.2-sol", "gpt-6.1-terra", "gpt-6-luna"],
  },
  {
    id: "claude",
    label: "Anthropic",
    url: "https://api.anthropic.com/v1/messages",
    model: "claude-sonnet-5-5",
    context: 200000,
    maxOutput: 16384,
    visionOk: true,
    models: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2", "claude-haiku-5-5"],
  },
  {
    id: "gemini",
    label: "Gemini",
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    model: "gemini-4-neon",
    context: 1048576,
    maxOutput: 16384,
    visionOk: true,
    models: ["gemini-4-carbon", "gemini-4-neon", "gemini-4-hydrogen", "gemini-3.8-flash"],
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    url: "https://api.deepseek.com/v1/chat/completions",
    model: "deepseek-flash",
    context: 1048576,
    maxOutput: 16384,
    visionOk: true,
    models: ["deepseek-flash", "deepseek-v4-pro"],
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    url: "https://openrouter.ai/api/v1/chat/completions",
    model: "openai/gpt-6.1-terra",
    context: 1048576,
    maxOutput: 16384,
    visionOk: true,
    models: [
      "openai/gpt-6.3-astra",
      "openai/gpt-6.1-terra",
      "anthropic/claude-sonnet-5-5",
      "google/gemini-4-neon",
      "deepseek/deepseek-flash",
    ],
  },
  {
    id: "ollama",
    label: "Ollama 本地",
    url: "http://127.0.0.1:11434/v1/chat/completions",
    model: "qwen4:35b",
    context: 131072,
    maxOutput: 8192,
    local: true,
    visionOk: true,
    models: ["qwen4:35b", "qwen3.8:27b", "gemma4:12b", "gpt-oss-20b"],
  },
];

function isLocalUrl(raw: string): boolean {
  try {
    const h = new URL(raw).hostname;
    return h === "localhost" || h === "127.0.0.1" || h === "::1";
  } catch {
    return false;
  }
}

function originOf(raw: string): string {
  try {
    return new URL(raw).origin;
  } catch {
    return "";
  }
}

export function ModelProviderSettings({ lang }: { lang: Language }) {
  const zh = lang.startsWith("zh");
  const [url, setUrl] = useState("");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [saved, setSaved] = useState<LlmProviderSummary | null>(null);
  const [contextWindow, setContextWindow] = useState("128000");
  const [maxOutput, setMaxOutput] = useState("16384");
  const [showAdv, setShowAdv] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; title: string; hint?: string } | null>(
    null,
  );

  const applySummary = useCallback((p: LlmProviderSummary) => {
    setSaved(p);
    setModel(p.model);
    setUrl(p.url);
    setContextWindow(String(p.context_window || 128000));
    setMaxOutput(String(p.max_output_tokens || 16384));
    setApiKey("");
  }, []);

  useEffect(() => {
    let active = true;
    void servicesApi
      .getLlm()
      .then((p) => {
        if (active) applySummary(p);
      })
      .catch((e: Error) => {
        if (active) setMsg({ kind: "err", title: e.message });
      });
    return () => {
      active = false;
    };
  }, [applySummary]);

  const localNow = isLocalUrl(url.trim());
  const sameHost = Boolean(saved?.url && originOf(url.trim()) && originOf(url.trim()) === originOf(saved.url));
  const willKeepKey = Boolean(saved?.has_key && sameHost && !apiKey.trim());
  const hostChanged = Boolean(saved?.has_key && !sameHost && !apiKey.trim() && !localNow);

  const applyPreset = (p: ProviderPreset) => {
    setUrl(p.url);
    setModel(p.model);
    setContextWindow(String(p.context));
    setMaxOutput(String(p.maxOutput));
    setMsg(null);
  };

  const activePreset = PRESETS.find((p) => originOf(p.url) === originOf(url.trim()));
  const modelSuggestions = activePreset
    ? activePreset.models
    : Array.from(new Set(PRESETS.flatMap((p) => p.models)));

  const save = async () => {
    if (!url.trim()) {
      setMsg({
        kind: "err",
        title: zh ? "请填写服务地址" : "Endpoint URL is required",
      });
      return;
    }
    if (!model.trim()) {
      setMsg({
        kind: "err",
        title: zh ? "请填写模型 ID" : "Model ID is required",
      });
      return;
    }
    if (!apiKey.trim() && !willKeepKey && !localNow) {
      setMsg({
        kind: "err",
        title: zh ? "请填写 API Key 后再保存" : "Enter an API key before saving",
        hint: zh
          ? "如使用本地 Ollama，可点击上方「Ollama 本地」预设，无需填写 API Key。"
          : "For local Ollama, select the Ollama preset above — no API key is required.",
      });
      return;
    }

    setBusy(true);
    setMsg(null);
    try {
      const next = await servicesApi.saveLlm({
        mode: "byok",
        context_window: Number(contextWindow) || 128000,
        max_output_tokens: Number(maxOutput) || 16384,
        url: url.trim(),
        model: model.trim(),
        ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
      });
      applySummary(next);
      window.dispatchEvent(new Event("wandesk-model"));
      setMsg({
        kind: "ok",
        title: zh ? `已保存配置 · ${next.model}` : `Saved · ${next.model}`,
        hint: zh
          ? "对话、窗口 AI 与桌面视觉助理均已生效。建议点一次「测试连接」确认 Key 与额度可用。"
          : "Chat, Window AI, and Vision Assistant are ready. Click Test Connection to verify your key and quota.",
      });
    } catch (e) {
      const d = describeAiError((e as Error).message, lang);
      setMsg({ kind: "err", title: d.title, hint: d.hint });
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await servicesApi.testLlm({
        url: url.trim(),
        model: model.trim(),
        ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
      });
      setMsg({
        kind: "ok",
        title: t(lang, "uiConnectedToMs", { v0: res.model, v1: res.latency_ms }),
        hint: zh
          ? "连接正常！如尚未保存当前修改，请点击「保存」使其生效。"
          : "Connection succeeded. Click Save if you haven't saved your changes yet.",
      });
    } catch (e) {
      const d = describeAiError((e as Error).message, lang);
      setMsg({
        kind: "err",
        title: d.title,
        hint: d.detail && d.detail !== d.hint ? `${d.hint}\n${d.detail}` : d.hint,
      });
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const next = await servicesApi.deleteLlm();
      applySummary(next);
      window.dispatchEvent(new Event("wandesk-model"));
      setMsg({
        kind: "ok",
        title: t(lang, "uiClearedCustomKey"),
      });
    } catch (e) {
      setMsg({ kind: "err", title: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="set-box">
      <div className="set-row set-byok-head">
        <div>
          <b>{zh ? "自带模型密钥（BYOK）" : "Bring Your Own Key (BYOK)"}</b>
          <small>
            {zh
              ? "密钥仅保存在本机 SQLite，直接请求你填写的模型服务，绝不经过第三方中转。"
              : "Keys stay in your local SQLite and talk directly to your chosen provider."}
          </small>
        </div>
        <span className={`set-status-pill ${saved?.has_key ? "ok" : "warn"}`}>
          <i />
          {saved?.has_key
            ? saved.key_hint === "local"
              ? zh
                ? "本地模型已就绪"
                : "Local Ready"
              : zh
                ? `已配置 ${saved.key_hint}`
                : `Ready ${saved.key_hint}`
            : zh
              ? "未配置 Key"
              : "Key Required"}
        </span>
      </div>

      <div className="set-row set-presets-row">
        <span className="set-presets-label">{zh ? "快速预设" : "Presets"}</span>
        <div className="set-presets">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`set-preset-chip ${activePreset?.id === p.id ? "on" : ""}`}
              onClick={() => applyPreset(p)}
            >
              {zh ? p.label : p.id === "ollama" ? "Ollama (Local)" : p.label}
            </button>
          ))}
        </div>
      </div>

      <label className="set-row set-inline-field">
        <span>{zh ? "服务地址" : "Endpoint"}</span>
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://api.openai.com/v1/responses"
        />
      </label>

      <label className="set-row set-inline-field">
        <span>{t(lang, "uiModelID")}</span>
        <input
          type="text"
          list="presets"
          value={model}
          onChange={(e) => setModel(e.target.value)}
          placeholder="gpt-6.1-terra / claude-sonnet-5-5"
        />
      </label>
      <datalist id="presets">
        {modelSuggestions.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>

      <label className="set-row set-inline-field">
        <span>API Key</span>
        <input
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={
            localNow
              ? zh
                ? "本地 Ollama 可留空"
                : "Optional for local Ollama"
              : willKeepKey
                ? t(lang, "uiSavedLeaveBlankToKeep", { v0: saved?.key_hint || "" })
                : "sk-..."
          }
        />
      </label>

      <div className="set-row set-byok-tips">
        <small>
          {hostChanged
            ? zh
              ? "⚠ 已切换服务商域名，请填写新服务商对应的 API Key 后保存。"
              : "⚠ Provider host changed — enter the API key for the new provider before saving."
            : zh
              ? "支持 OpenAI (/responses、/chat/completions) 与 Anthropic (/messages) 协议；桌面视觉助理需要支持图片输入的多模态模型（如 GPT / Claude / Gemini）。"
              : "Supports OpenAI (/responses, /chat/completions) and Anthropic (/messages). Vision Assistant requires a multimodal model (GPT / Claude / Gemini)."}
        </small>
      </div>

      <button
        type="button"
        className="set-row set-adv-toggle"
        onClick={() => setShowAdv((v) => !v)}
      >
        <span>{zh ? "高级参数（上下文窗口 / 最大输出）" : "Advanced (Context / Max output)"}</span>
        <span className="v">
          {contextWindow} / {maxOutput} {showAdv ? "▴" : "▾"}
        </span>
      </button>

      {showAdv && (
        <div className="set-row set-inline-nums">
          <label className="set-num-pair">
            <span>{t(lang, "uiContextWindowTokens")}</span>
            <input
              type="number"
              min={8192}
              value={contextWindow}
              onChange={(e) => setContextWindow(e.target.value)}
            />
          </label>
          <label className="set-num-pair">
            <span>{t(lang, "uiMaxOutputTokens")}</span>
            <input
              type="number"
              min={1}
              value={maxOutput}
              onChange={(e) => setMaxOutput(e.target.value)}
            />
          </label>
        </div>
      )}

      <div className="set-row set-provider-foot">
        <div>
          {saved?.has_key && (
            <button
              type="button"
              className="btn ghost"
              disabled={busy}
              onClick={() => void clear()}
            >
              {t(lang, "uiClearCustomKey")}
            </button>
          )}
        </div>
        <div className="set-provider-actions">
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void test()}
          >
            {busy ? (zh ? "检测中..." : "Testing...") : t(lang, "uiTestConnection")}
          </button>
          <button
            type="button"
            className="btn pri"
            disabled={busy}
            onClick={() => void save()}
          >
            {busy ? t(lang, "uiSaving") : t(lang, "uiSave2")}
          </button>
        </div>
      </div>

      {msg && (
        <div className={`set-row set-provider-msg ${msg.kind}`}>
          <div>
            <b>{msg.title}</b>
            {msg.hint && <small className="set-provider-hint">{msg.hint}</small>}
          </div>
        </div>
      )}
    </div>
  );
}
