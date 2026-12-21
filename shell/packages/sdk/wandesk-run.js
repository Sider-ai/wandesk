// Wandesk 2.0 桌面代码执行器（window.__wandeskRun / window.__wandeskRunCancel）
// 仅由应用 iframe 内的 SDK 按需加载。
(() => {
  if (typeof window.__wandeskRun === "function") return;

  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const MAX_LOGS = 100;
  const MAX_LOG_LEN = 500;
  const MAX_SERIALIZE_DEPTH = 8;
  const MAX_SNAPSHOT_ITEMS = 400;

  const activeControllers = new Map();
  let runQueue = Promise.resolve();

  // 自校准 AsyncFunction 头部占用的行数，保证不同 JS 引擎下 error.line 都从 1 精确计起。
  const HEADER_LINES = (() => {
    try {
      const probe = new AsyncFunction("__p", "throw new Error('__probe__');\n//# sourceURL=__wandesk_probe__.js");
      let line = 2;
      probe(0).catch((err) => {
        const m = String(err?.stack || "").match(/__wandesk_probe__\.js:(\d+)/);
        if (m) line = Math.max(0, Number(m[1]) - 1);
      });
      // 同步方式测一次，保证立即可用
      const syncFn = new Function("__p", "throw new Error('__probe__');\n//# sourceURL=__wandesk_probe_sync__.js");
      try {
        syncFn(0);
      } catch (e) {
        const m = String(e?.stack || "").match(/__wandesk_probe_sync__\.js:(\d+)/);
        if (m) return Math.max(0, Number(m[1]) - 1);
      }
      return line;
    } catch {
      return 2;
    }
  })();

  function isElement(v) {
    return !!(v && typeof v === "object" && v.nodeType === 1 && typeof v.tagName === "string");
  }

  function describeElement(el) {
    const tag = el.tagName.toLowerCase();
    const id = el.id ? `#${el.id}` : "";
    let cls = "";
    if (typeof el.className === "string" && el.className.trim()) {
      cls = "." + el.className.trim().split(/\s+/).slice(0, 3).join(".");
    }
    const text = String(el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40);
    return text ? `<${tag}${id}${cls}> ${text}` : `<${tag}${id}${cls}>`;
  }

  function serialize(value, depth = 0, seen = new Set()) {
    if (value === undefined) return null;
    if (value === null) return null;
    const t = typeof value;
    if (t === "boolean" || t === "string") return value;
    if (t === "number") return Number.isFinite(value) ? value : String(value);
    if (t === "bigint" || t === "symbol") return String(value);
    if (t === "function") {
      const name = value.name ? `${value.name}` : "";
      return `[Function ${name}(${value.length})]`;
    }
    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString();
    }
    if (value instanceof RegExp) return String(value);
    if (value instanceof Error) {
      return {
        name: String(value.name || "Error"),
        message: String(value.message || ""),
        stack: typeof value.stack === "string" ? value.stack.slice(0, 2000) : undefined,
      };
    }
    if (value instanceof ArrayBuffer) {
      return `[binary ${value.byteLength} bytes]`;
    }
    if (ArrayBuffer.isView(value)) {
      return `[binary ${value.byteLength} bytes]`;
    }
    if (isElement(value)) {
      return describeElement(value);
    }
    if (seen.has(value)) return "[Circular]";
    if (depth >= MAX_SERIALIZE_DEPTH) {
      return Array.isArray(value) ? `[Array(${value.length})]` : "[Object]";
    }

    seen.add(value);
    try {
      if (value instanceof Map) {
        return Array.from(value.entries()).map(([k, v]) => [
          serialize(k, depth + 1, seen),
          serialize(v, depth + 1, seen),
        ]);
      }
      if (value instanceof Set) {
        return Array.from(value.values()).map((v) => serialize(v, depth + 1, seen));
      }
      if (Array.isArray(value)) {
        return value.map((item) => serialize(item, depth + 1, seen));
      }
      const out = {};
      for (const k of Object.keys(value)) {
        try {
          out[k] = serialize(value[k], depth + 1, seen);
        } catch (err) {
          out[k] = `[Unreadable: ${err?.message || err}]`;
        }
      }
      return out;
    } finally {
      seen.delete(value);
    }
  }

  function formatLogArg(arg) {
    if (typeof arg === "string") return arg;
    try {
      const s = serialize(arg);
      return typeof s === "string" ? s : JSON.stringify(s);
    } catch {
      return String(arg);
    }
  }

  function extractLine(err) {
    const stack = String(err?.stack || "");
    const m = stack.match(/wandesk-run-exec\.js:(\d+)/);
    if (m) {
      const raw = Number(m[1]);
      if (Number.isFinite(raw) && raw > 0) {
        return Math.max(1, raw - HEADER_LINES);
      }
    }
    if (typeof err?.lineNumber === "number" && err.lineNumber > 0) {
      return Math.max(1, err.lineNumber - HEADER_LINES);
    }
    return undefined;
  }

  function codeSnippetAt(code, line) {
    if (typeof code !== "string" || !line || line < 1) return undefined;
    const lines = code.split("\n");
    const from = Math.max(0, line - 3);
    const to = Math.min(lines.length, line + 2);
    if (from >= to) return undefined;
    return lines
      .slice(from, to)
      .map((text, idx) => {
        const n = from + idx + 1;
        return `${n === line ? ">>>" : "   "} ${n}: ${text.slice(0, 160)}`;
      })
      .join("\n");
  }

  function formatError(err, code) {
    const name = String(err?.name || "Error");
    const message = String(err?.message || err || "Unknown error");
    const line = extractLine(err);
    const snippet = codeSnippetAt(code, line);
    const stack = typeof err?.stack === "string" ? err.stack.slice(0, 2000) : undefined;
    return {
      name,
      message,
      ...(line != null ? { line } : {}),
      ...(snippet ? { snippet } : {}),
      ...(stack ? { stack } : {}),
    };
  }

  // --- inspect(value, depth?) ---
  function fnSignature(fn) {
    try {
      const src = Function.prototype.toString.call(fn);
      const m = src.match(/^[^(]*\(([^)]*)\)/);
      const params = m
        ? m[1]
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .replace(/\/\/.*/g, "")
            .replace(/\s+/g, " ")
            .trim()
        : "";
      return `Function(${params})`;
    } catch {
      return `Function(${fn.length})`;
    }
  }

  function inspect(value, maxDepth = 2) {
    const limit = Math.min(5, Math.max(0, Number.isFinite(maxDepth) ? Math.floor(maxDepth) : 2));
    const seen = new Set();

    function fmt(val, depth) {
      if (val === null) return "null";
      if (val === undefined) return "undefined";
      const t = typeof val;
      if (t === "string") {
        const s = val.length > 80 ? val.slice(0, 80) + "…" : val;
        return JSON.stringify(s);
      }
      if (t === "number" || t === "boolean" || t === "bigint" || t === "symbol") return String(val);
      if (t === "function") return fnSignature(val);
      if (val instanceof Date) return `Date(${val.toISOString()})`;
      if (val instanceof RegExp) return String(val);
      if (isElement(val)) return describeElement(val);
      if (val instanceof ArrayBuffer || ArrayBuffer.isView(val)) {
        return `[binary ${val.byteLength} bytes]`;
      }
      if (seen.has(val)) return "[Circular]";

      if (Array.isArray(val)) {
        if (depth >= limit) return `Array(${val.length})`;
        seen.add(val);
        try {
          const items = val.slice(0, 5).map((item) => fmt(item, depth + 1));
          if (val.length > 5) items.push(`… +${val.length - 5}`);
          return `Array(${val.length}) [${items.join(", ")}]`;
        } finally {
          seen.delete(val);
        }
      }

      const ctor = val?.constructor?.name && val.constructor.name !== "Object" ? val.constructor.name : "";
      if (depth >= limit) {
        return ctor || "{…}";
      }

      seen.add(val);
      try {
        const pad = "  ".repeat(depth + 1);
        const endPad = "  ".repeat(depth);
        const lines = [];
        const ownKeys = Object.getOwnPropertyNames(val);
        for (const k of ownKeys) {
          let v;
          try {
            v = val[k];
          } catch (e) {
            lines.push(`${pad}${k}: [Getter threw: ${e?.message || e}]`);
            continue;
          }
          if (typeof v === "function") {
            lines.push(`${pad}${k}: ${fnSignature(v)}`);
          } else {
            lines.push(`${pad}${k}: ${fmt(v, depth + 1)}`);
          }
        }

        // 收集原型链上的方法（止于 Object.prototype）
        const ownSet = new Set(ownKeys);
        let proto = Object.getPrototypeOf(val);
        while (proto && proto !== Object.prototype) {
          for (const k of Object.getOwnPropertyNames(proto)) {
            if (k === "constructor" || ownSet.has(k)) continue;
            ownSet.add(k);
            const desc = Object.getOwnPropertyDescriptor(proto, k);
            if (!desc) continue;
            if (typeof desc.value === "function") {
              lines.push(`${pad}${k}: ${fnSignature(desc.value)}`);
            } else if (typeof desc.get === "function") {
              try {
                lines.push(`${pad}${k}: ${fmt(val[k], depth + 1)}`);
              } catch {
                lines.push(`${pad}${k}: [Getter]`);
              }
            }
          }
          proto = Object.getPrototypeOf(proto);
        }

        if (lines.length === 0) return ctor ? `${ctor} {}` : "{}";
        const head = ctor ? `${ctor} {` : "{";
        return `${head}\n${lines.join("\n")}\n${endPad}}`;
      } finally {
        seen.delete(val);
      }
    }

    return fmt(value, 0);
  }

  // --- DOM 帮手函数 ---
  function createHelpers(signal) {
    let refMap = new Map();
    let lastItems = [];

    function $(sel, root) {
      const base = root || document;
      return base ? base.querySelector(sel) : null;
    }

    function $$(sel, root) {
      const base = root || document;
      return base ? Array.from(base.querySelectorAll(sel)) : [];
    }

    function isVisible(el) {
      if (!isElement(el)) return false;
      if (el.hidden || el.getAttribute("aria-hidden") === "true") return false;
      try {
        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
      } catch {}
      if (typeof el.getBoundingClientRect === "function") {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) return false;
      }
      return true;
    }

    const INTERACTIVE_TAGS = new Set(["BUTTON", "A", "INPUT", "TEXTAREA", "SELECT", "OPTION", "SUMMARY"]);
    const INTERACTIVE_ROLES = new Set([
      "button",
      "link",
      "textbox",
      "combobox",
      "checkbox",
      "radio",
      "switch",
      "tab",
      "menuitem",
      "option",
      "slider",
      "spinbutton",
      "grid",
      "toolbar",
      "heading",
      "dialog",
      "tablist",
    ]);

    function inferRole(el) {
      const explicit = el.getAttribute("role");
      if (explicit) return explicit;
      const tag = el.tagName;
      if (tag === "BUTTON") return "button";
      if (tag === "A" && el.hasAttribute("href")) return "link";
      if (tag === "TEXTAREA") return "textbox";
      if (tag === "SELECT") return "combobox";
      if (tag === "INPUT") {
        const t = (el.type || "text").toLowerCase();
        if (t === "checkbox") return "checkbox";
        if (t === "radio") return "radio";
        if (t === "button" || t === "submit" || t === "reset") return "button";
        return "textbox";
      }
      if (/^H[1-6]$/.test(tag)) return "heading";
      if (tag === "TABLE") return "grid";
      if (tag === "DIALOG") return "dialog";
      return "";
    }

    function ownText(el) {
      let text = "";
      for (const node of el.childNodes) {
        if (node.nodeType === 3) text += node.nodeValue || "";
      }
      return text.replace(/\s+/g, " ").trim();
    }

    function labelOf(el) {
      const raw =
        el.getAttribute("aria-label") ||
        el.getAttribute("title") ||
        el.getAttribute("placeholder") ||
        (INTERACTIVE_TAGS.has(el.tagName) || /^H[1-6]$/.test(el.tagName)
          ? (el.textContent || "").replace(/\s+/g, " ").trim()
          : ownText(el));
      return String(raw || "").replace(/\s+/g, " ").trim().slice(0, 60);
    }

    function snapshot(root) {
      refMap = new Map();
      lastItems = [];
      const start =
        typeof root === "string"
          ? $(root)
          : isElement(root)
            ? root
            : typeof document !== "undefined"
              ? document.body || document.documentElement
              : null;
      if (!start) return "";

      const lines = [];
      let count = 0;
      let omitted = 0;

      function walk(el, depth) {
        if (!isElement(el)) return;
        const tag = el.tagName;
        if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT" || tag === "TEMPLATE") return;
        if (!isVisible(el)) return;

        const role = inferRole(el);
        const label = labelOf(el);
        const interactive =
          INTERACTIVE_TAGS.has(tag) ||
          INTERACTIVE_ROLES.has(role) ||
          el.isContentEditable ||
          typeof el.onclick === "function" ||
          el.tabIndex >= 0;

        let nextDepth = depth;
        if (interactive || label) {
          if (count < MAX_SNAPSHOT_ITEMS) {
            count++;
            refMap.set(count, el);
            const parts = [`${"  ".repeat(Math.min(depth, 8))}[${count}]`];
            parts.push(role || tag.toLowerCase());
            if (label) parts.push(JSON.stringify(label));
            if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
              const t = (el.type || "").toLowerCase();
              const ac = (el.getAttribute("autocomplete") || "").toLowerCase();
              if (t === "checkbox" || t === "radio") {
                parts.push(el.checked ? "checked" : "unchecked");
              } else if (t === "password" || ac.includes("password") || ac.startsWith("cc-")) {
                parts.push(el.value ? 'value="[redacted]"' : 'value=""');
              } else if (t !== "button" && t !== "submit" && t !== "reset") {
                parts.push(`value=${JSON.stringify(String(el.value || "").slice(0, 40))}`);
              }
            } else if (el.getAttribute("aria-checked") != null) {
              parts.push(`checked=${el.getAttribute("aria-checked")}`);
            } else if (el.getAttribute("aria-pressed") === "true") {
              parts.push("pressed");
            }
            lines.push(parts.join(" "));
            lastItems.push({ ref: count, role: role || tag.toLowerCase(), label, el });
            nextDepth = depth + 1;
          } else {
            omitted++;
          }
        }

        for (const child of el.children) {
          walk(child, nextDepth);
        }
      }

      walk(start, 0);
      if (omitted > 0) {
        lines.push(`... ${omitted} more items omitted; pass a CSS selector to snapshot(selector) to narrow scope`);
      }
      return lines.join("\n");
    }

    function similarity(a, b) {
      if (!a || !b) return 0;
      const la = a.toLowerCase();
      const lb = b.toLowerCase();
      if (la === lb) return 1000;
      if (lb.includes(la)) return 500 - Math.abs(lb.length - la.length);
      if (la.includes(lb)) return 300 - Math.abs(lb.length - la.length);
      let hits = 0;
      for (const ch of new Set(la)) {
        if (lb.includes(ch)) hits++;
      }
      return hits;
    }

    snapshot.find = function find(text) {
      const q = String(text || "").trim();
      if (!q) throw new Error("snapshot.find requires a non-empty text query");
      if (lastItems.length === 0) snapshot();
      const lower = q.toLowerCase();
      const exact = lastItems.find((it) => it.label.toLowerCase() === lower);
      if (exact) return exact.ref;
      const partial = lastItems.find((it) => it.label.toLowerCase().includes(lower));
      if (partial) return partial.ref;
      const ranked = [...lastItems]
        .filter((it) => it.label)
        .map((it) => ({ it, score: similarity(q, it.label) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
        .map(({ it }) => `[${it.ref}] ${it.role} ${JSON.stringify(it.label)}`);
      throw new Error(
        `snapshot.find('${q}') found no match.${ranked.length ? ` Closest: ${ranked.join(", ")}` : ""}`,
      );
    };

    function resolveTarget(target) {
      if (typeof target === "number") {
        const el = refMap.get(target);
        if (!el) throw new Error(`Element ref [${target}] not found in latest snapshot`);
        return el;
      }
      if (typeof target === "string") {
        const el = $(target);
        if (!el) throw new Error(`Element matching selector '${target}' not found`);
        return el;
      }
      if (isElement(target)) return target;
      throw new Error("Target must be a snapshot ref number, CSS selector, or Element");
    }

    function centerOf(el) {
      if (typeof el.getBoundingClientRect !== "function") return { x: 0, y: 0 };
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }

    function click(target) {
      const el = resolveTarget(target);
      const { x, y } = centerOf(el);
      const common = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, button: 0 };
      if (typeof PointerEvent !== "undefined") {
        el.dispatchEvent(new PointerEvent("pointerdown", { ...common, pointerId: 1, isPrimary: true }));
      }
      el.dispatchEvent(new MouseEvent("mousedown", common));
      if (typeof el.focus === "function") {
        try {
          el.focus();
        } catch {}
      }
      if (typeof PointerEvent !== "undefined") {
        el.dispatchEvent(new PointerEvent("pointerup", { ...common, pointerId: 1, isPrimary: true }));
      }
      el.dispatchEvent(new MouseEvent("mouseup", common));
      el.dispatchEvent(new MouseEvent("click", common));
      return el;
    }

    function type(target, text, opts = {}) {
      const el = resolveTarget(target);
      const val = String(text ?? "");
      if (typeof el.focus === "function") {
        try {
          el.focus();
        } catch {}
      }
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
        const proto =
          el.tagName === "TEXTAREA"
            ? window.HTMLTextAreaElement?.prototype
            : window.HTMLInputElement?.prototype;
        const setter = proto ? Object.getOwnPropertyDescriptor(proto, "value")?.set : null;
        const next = opts.clear === false ? `${el.value || ""}${val}` : val;
        if (setter) setter.call(el, next);
        else el.value = next;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        return el;
      }
      if (el.isContentEditable) {
        if (opts.clear !== false) {
          try {
            document.execCommand?.("selectAll", false);
          } catch {}
        }
        const ok = typeof document.execCommand === "function" && document.execCommand("insertText", false, val);
        if (!ok) {
          el.textContent = opts.clear === false ? `${el.textContent || ""}${val}` : val;
          el.dispatchEvent(new Event("input", { bubbles: true }));
        }
        return el;
      }
      throw new Error(`Target ${describeElement(el)} is not an input, textarea, or contenteditable element`);
    }

    function press(keyCombo, target) {
      const el = target != null ? resolveTarget(target) : document.activeElement || document.body;
      const parts = String(keyCombo || "").split("+").map((p) => p.trim()).filter(Boolean);
      const key = parts.pop() || "";
      const mods = new Set(parts.map((p) => p.toLowerCase()));
      const init = {
        key,
        bubbles: true,
        cancelable: true,
        ctrlKey: mods.has("control") || mods.has("ctrl"),
        metaKey: mods.has("meta") || mods.has("cmd") || mods.has("command"),
        altKey: mods.has("alt") || mods.has("option"),
        shiftKey: mods.has("shift"),
      };
      el.dispatchEvent(new KeyboardEvent("keydown", init));
      el.dispatchEvent(new KeyboardEvent("keyup", init));
      return el;
    }

    function drag(from, to) {
      const startEl = resolveTarget(from);
      const endEl = resolveTarget(to);
      const a = centerOf(startEl);
      const b = centerOf(endEl);
      const steps = 6;
      const fire = (el, typeName, x, y, buttons) => {
        const init = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, button: 0, buttons };
        if (typeName.startsWith("pointer") && typeof PointerEvent !== "undefined") {
          el.dispatchEvent(new PointerEvent(typeName, { ...init, pointerId: 1, isPrimary: true }));
        } else {
          el.dispatchEvent(new MouseEvent(typeName, init));
        }
      };
      fire(startEl, "pointerdown", a.x, a.y, 1);
      fire(startEl, "mousedown", a.x, a.y, 1);
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const x = a.x + (b.x - a.x) * t;
        const y = a.y + (b.y - a.y) * t;
        const el = (typeof document.elementFromPoint === "function" && document.elementFromPoint(x, y)) || endEl;
        fire(el, "pointermove", x, y, 1);
        fire(el, "mousemove", x, y, 1);
      }
      fire(endEl, "pointerup", b.x, b.y, 0);
      fire(endEl, "mouseup", b.x, b.y, 0);
      return true;
    }

    function sleep(ms) {
      const wait = Math.max(0, Number(ms) || 0);
      return new Promise((resolve, reject) => {
        if (signal?.aborted) {
          reject(new DOMException("Aborted", "AbortError"));
          return;
        }
        const onAbort = () => {
          clearTimeout(timer);
          reject(new DOMException("Aborted", "AbortError"));
        };
        const timer = setTimeout(() => {
          signal?.removeEventListener("abort", onAbort);
          resolve();
        }, wait);
        signal?.addEventListener("abort", onAbort, { once: true });
      });
    }

    async function waitFor(condition, opts = {}) {
      const timeout = Math.max(50, Number(opts.timeout) || 5000);
      const interval = Math.max(10, Number(opts.interval) || 50);
      const deadline = Date.now() + timeout;
      const check = typeof condition === "string" ? () => $(condition) : condition;
      if (typeof check !== "function") {
        throw new Error("waitFor condition must be a CSS selector or function");
      }
      for (;;) {
        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
        const res = await check();
        if (res) return res;
        if (Date.now() >= deadline) {
          throw new Error(
            `waitFor timed out after ${timeout}ms${typeof condition === "string" ? ` waiting for '${condition}'` : ""}`,
          );
        }
        await sleep(Math.min(interval, Math.max(10, deadline - Date.now())));
      }
    }

    return { $, $$, snapshot, click, type, press, drag, waitFor, sleep, inspect };
  }

  async function executeOnce({ code, args = {}, scope = {}, timeout = 60_000, callId }) {
    const started = Date.now();
    const logs = [];
    const ac = new AbortController();
    const id = callId || `run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    activeControllers.set(id, ac);

    if (!window.__wandeskRunState || typeof window.__wandeskRunState !== "object") {
      window.__wandeskRunState = {};
    }

    const origLog = console.log;
    const origWarn = console.warn;
    const origError = console.error;
    const pushLog = (level, items) => {
      if (logs.length >= MAX_LOGS) return;
      const text = items.map(formatLogArg).join(" ");
      const line = (level === "log" ? text : `[${level}] ${text}`).slice(0, MAX_LOG_LEN);
      logs.push(line);
    };

    console.log = (...items) => {
      pushLog("log", items);
      try { origLog.apply(console, items); } catch {}
    };
    console.warn = (...items) => {
      pushLog("warn", items);
      try { origWarn.apply(console, items); } catch {}
    };
    console.error = (...items) => {
      pushLog("error", items);
      try { origError.apply(console, items); } catch {}
    };

    const helpers = createHelpers(ac.signal);
    const bindings = {
      ...helpers,
      ...scope,
      args,
      state: window.__wandeskRunState,
      signal: ac.signal,
    };

    let timer = null;
    try {
      const names = Object.keys(bindings);
      const values = names.map((n) => bindings[n]);
      let fn;
      try {
        fn = new AsyncFunction(...names, `${String(code || "")}\n//# sourceURL=wandesk-run-exec.js`);
      } catch (syntaxErr) {
        return {
          ok: false,
          error: formatError(syntaxErr, code),
          logs,
          ms: Date.now() - started,
        };
      }

      const timeoutMs = Math.max(10, Number(timeout) || 60_000);
      const execPromise = Promise.resolve().then(() => fn(...values));
      // 防止超时后原 Promise 再 reject 触发未处理异常
      execPromise.catch(() => {});

      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error(`Execution timed out after ${timeoutMs}ms`);
          err.name = "TimeoutError";
          ac.abort(err);
          reject(err);
        }, timeoutMs);
      });

      const cancelPromise = new Promise((_, reject) => {
        ac.signal.addEventListener(
          "abort",
          () => {
            const reason = ac.signal.reason;
            if (reason instanceof Error) reject(reason);
            else {
              const err = new Error("Execution aborted");
              err.name = "AbortError";
              reject(err);
            }
          },
          { once: true },
        );
      });

      const rawResult = await Promise.race([execPromise, timeoutPromise, cancelPromise]);
      return {
        ok: true,
        result: serialize(rawResult),
        logs,
        ms: Date.now() - started,
      };
    } catch (err) {
      return {
        ok: false,
        error: formatError(err, code),
        logs,
        ms: Date.now() - started,
      };
    } finally {
      clearTimeout(timer);
      activeControllers.delete(id);
      console.log = origLog;
      console.warn = origWarn;
      console.error = origError;
    }
  }

  function encodeCanvas(canvas, quality) {
    let url = "";
    try {
      url = canvas.toDataURL("image/webp", quality);
    } catch {}
    if (!url || !url.startsWith("data:image/webp")) {
      url = canvas.toDataURL("image/jpeg", quality);
    }
    return url;
  }

  function scaleToCanvas(source, srcW, srcH, maxEdge, bg) {
    const scale = Math.min(1, maxEdge / Math.max(srcW, srcH, 1));
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));
    const out = document.createElement("canvas");
    out.width = w;
    out.height = h;
    const ctx = out.getContext("2d");
    if (bg) {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(source, 0, 0, w, h);
    return { canvas: out, width: w, height: h };
  }

  function collectCssText() {
    let css = "";
    for (const sheet of Array.from(document.styleSheets || [])) {
      try {
        for (const rule of Array.from(sheet.cssRules || [])) {
          css += rule.cssText + "\n";
        }
      } catch {}
    }
    return css;
  }

  function inlineImageDataUrl(img) {
    if (!img.complete || !img.naturalWidth || !img.naturalHeight) return null;
    if (img.src && img.src.startsWith("data:")) return img.src;
    try {
      const c = document.createElement("canvas");
      c.width = Math.min(img.naturalWidth, 1280);
      c.height = Math.max(1, Math.round((img.naturalHeight * c.width) / img.naturalWidth));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL("image/png");
    } catch {
      return null;
    }
  }

  async function captureScreenshot(options) {
    const started = Date.now();
    const selector = typeof options?.selector === "string" ? options.selector.trim() : "";
    const maxEdge = Math.min(1600, Math.max(320, Number(options?.maxWidth) || 1280));
    const quality = Math.min(0.95, Math.max(0.4, Number(options?.quality) || 0.72));
    try {
      let target = selector ? document.querySelector(selector) : document.body;
      if (!target) {
        return { ok: false, error: { name: "Error", message: `Selector not found: ${selector}` }, logs: [], ms: Date.now() - started };
      }

      // Fast path: direct <canvas> target or dominant full-viewport <canvas> (e.g. Photo Studio, 3D, Whiteboard, Games)
      let directCanvas = target.tagName === "CANVAS" ? target : null;
      // A page canvas may extend well beyond the visible area. Vision uses
      // viewport coordinates, so it must also see the surrounding controls.
      if (!directCanvas && !selector && !options?.viewport) {
        const vw = Math.max(1, window.innerWidth);
        const vh = Math.max(1, window.innerHeight);
        const canvases = Array.from(document.querySelectorAll("canvas")).filter((c) => {
          const r = c.getBoundingClientRect();
          return r.width * r.height >= vw * vh * 0.65 && c.width > 0 && c.height > 0;
        });
        if (canvases.length === 1) directCanvas = canvases[0];
      }
      if (directCanvas) {
        try {
          const { canvas, width, height } = scaleToCanvas(directCanvas, directCanvas.width, directCanvas.height, maxEdge);
          const dataUrl = encodeCanvas(canvas, quality);
          return { ok: true, result: { dataUrl, width, height, mode: "canvas", ms: Date.now() - started }, logs: [], ms: Date.now() - started };
        } catch {}
      }

      // General DOM + hybrid Canvas path via SVG foreignObject
      const rect = target === document.body
        ? { width: window.innerWidth, height: window.innerHeight }
        : target.getBoundingClientRect();
      const srcW = Math.max(1, Math.round(rect.width || window.innerWidth));
      const srcH = Math.max(1, Math.round(rect.height || window.innerHeight));
      const computedBg = getComputedStyle(target).backgroundColor;
      const bodyBg = getComputedStyle(document.body).backgroundColor;
      const bg = computedBg && computedBg !== "rgba(0, 0, 0, 0)" && computedBg !== "transparent"
        ? computedBg
        : bodyBg && bodyBg !== "rgba(0, 0, 0, 0)" && bodyBg !== "transparent"
          ? bodyBg
          : "#ffffff";

      const clone = target.cloneNode(true);

      // Sync live inputs, canvases, and inline same-origin images
      const origEls = [target, ...Array.from(target.querySelectorAll("*"))];
      const cloneEls = [clone, ...Array.from(clone.querySelectorAll("*"))];
      const len = Math.min(origEls.length, cloneEls.length);
      for (let i = 0; i < len; i++) {
        const o = origEls[i];
        const c = cloneEls[i];
        if (!o || !c || o.tagName !== c.tagName) continue;
        if (o.tagName === "INPUT") {
          c.setAttribute("value", o.type === "password" ? "" : o.value || "");
          c.toggleAttribute("checked", o.checked);
        } else if (o.tagName === "SELECT") {
          for (let j = 0; j < o.options.length; j++)
            c.options[j].toggleAttribute("selected", o.options[j].selected);
        } else if (o.tagName === "TEXTAREA") {
          c.textContent = o.value || "";
        } else if (o.tagName === "CANVAS" && o.width > 0 && o.height > 0) {
          try {
            const r = o.getBoundingClientRect();
            // Offscreen pages still reserve their layout space in the clone.
            if (options?.viewport && (!r.width || !r.height || r.right <= 0 || r.bottom <= 0 ||
                r.left >= srcW || r.top >= srcH)) continue;
            const img = document.createElement("img");
            img.src = o.toDataURL("image/png");
            img.className = o.className;
            img.setAttribute("style", c.getAttribute("style") || "");
            img.style.width = `${r.width || o.width}px`;
            img.style.height = `${r.height || o.height}px`;
            c.replaceWith(img);
          } catch {}
        } else if (o.tagName === "IMG") {
          const inlined = inlineImageDataUrl(o);
          if (inlined) c.setAttribute("src", inlined);
          else c.removeAttribute("src");
        }
        const inlineStyle = c.getAttribute && c.getAttribute("style");
        if (inlineStyle && /url\(/i.test(inlineStyle)) {
          c.setAttribute("style", inlineStyle.replace(/url\(\s*(['"]?)(?!data:|#)[^)]+\1\s*\)/gi, "none"));
        }
        if (o.tagName === "image" || o.tagName === "IMAGE") {
          for (const attr of ["href", "xlink:href"]) {
            const val = c.getAttribute(attr);
            if (val && !val.startsWith("data:") && !val.startsWith("#")) c.removeAttribute(attr);
          }
        }
      }

      // cloneNode loses scroll offsets. Keep the page under the cursor when
      // the editor is scrolled, without moving the surrounding toolbar.
      if (options?.viewport) {
        for (let i = 0; i < len; i++) {
          const original = origEls[i];
          if (!original.scrollTop && !original.scrollLeft) continue;
          for (const child of cloneEls[i].children) {
            if (child.style) child.style.translate = `${-original.scrollLeft}px ${-original.scrollTop}px`;
          }
        }
      }
      clone.querySelectorAll("script, noscript, iframe, link[rel='stylesheet']").forEach((el) => el.remove());
      // HTML comments can contain "--", which is invalid inside SVG XML.
      const comments = document.createTreeWalker(clone, NodeFilter.SHOW_COMMENT);
      const discarded = [];
      while (comments.nextNode()) discarded.push(comments.currentNode);
      for (const comment of discarded) comment.remove();
      const cssText = collectCssText()
        .replace(/@font-face\s*\{[^}]*\}/g, "")
        .replace(/url\(\s*(['"]?)(?!data:)[^)]+\1\s*\)/g, "none");
      const wrap = document.createElement("div");
      wrap.style.width = `${srcW}px`;
      wrap.style.height = `${srcH}px`;
      wrap.style.overflow = "hidden";
      wrap.style.background = bg;
      const styleEl = document.createElement("style");
      // The SVG is a new document. Starting entrance animations at frame zero
      // makes an already-open app (e.g. Spreadsheet's .view) transparent.
      styleEl.textContent = cssText + "\n*, *::before, *::after { animation: none !important; transition: none !important; }";
      wrap.appendChild(styleEl);
      wrap.appendChild(clone);

      const xhtml = new XMLSerializer()
        .serializeToString(wrap)
        .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${srcW}" height="${srcH}"><foreignObject width="100%" height="100%">${xhtml}</foreignObject></svg>`;
      const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      let img;
      try {
        img = await new Promise((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error("Failed to rasterize DOM screenshot"));
          el.src = svgDataUrl;
        });
        const { canvas, width, height } = scaleToCanvas(img, srcW, srcH, maxEdge, bg);
        const dataUrl = encodeCanvas(canvas, quality);
        return { ok: true, result: { dataUrl, width, height, mode: "dom", ms: Date.now() - started }, logs: [], ms: Date.now() - started };
      } catch (rasterErr) {
        // Fallback 1: composite all visible <canvas> elements in viewport (e.g. multi-page Word/PDF/Spreadsheet)
        const visibleCanvases = Array.from(target.querySelectorAll("canvas")).filter((c) => {
          if (c.width <= 0 || c.height <= 0) return false;
          const r = c.getBoundingClientRect();
          return r.width > 10 && r.height > 10 && r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth;
        });
        if (visibleCanvases.length) {
          const comp = document.createElement("canvas");
          comp.width = srcW;
          comp.height = srcH;
          const cctx = comp.getContext("2d");
          if (cctx) {
            cctx.fillStyle = bg;
            cctx.fillRect(0, 0, srcW, srcH);
            const baseRect = target === document.body ? { left: 0, top: 0 } : target.getBoundingClientRect();
            for (const c of visibleCanvases) {
              const r = c.getBoundingClientRect();
              try {
                cctx.drawImage(c, Math.round(r.left - baseRect.left), Math.round(r.top - baseRect.top), Math.round(r.width), Math.round(r.height));
              } catch {}
            }
          }
          const { canvas, width, height } = scaleToCanvas(comp, srcW, srcH, maxEdge, bg);
          const dataUrl = encodeCanvas(canvas, quality);
          return { ok: true, result: { dataUrl, width, height, mode: "canvas-composite", ms: Date.now() - started }, logs: [], ms: Date.now() - started };
        }
        // A cropped SVG stage cannot be used as a viewport coordinate map.
        if (options?.viewport) throw rasterErr;
        // Fallback 2: rasterize the largest visible <svg> stage (e.g. Presentations slide / Whiteboard canvas)
        const visibleSvgs = Array.from(target.querySelectorAll("svg"))
          .map((s) => ({ el: s, r: s.getBoundingClientRect() }))
          .filter(({ r }) => r.width >= 120 && r.height >= 80 && r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth)
          .sort((a, b) => (b.r.width * b.r.height) - (a.r.width * a.r.height));
        if (!visibleSvgs.length) throw rasterErr;
        const { el: bestSvg, r: svgRect } = visibleSvgs[0];
        const svgClone = bestSvg.cloneNode(true);
        svgClone.removeAttribute("xmlns");
        if (!svgClone.getAttribute("width")) svgClone.setAttribute("width", String(Math.round(svgRect.width)));
        if (!svgClone.getAttribute("height")) svgClone.setAttribute("height", String(Math.round(svgRect.height)));
        svgClone.querySelectorAll("image").forEach((im) => {
          for (const attr of ["href", "xlink:href"]) {
            const v = im.getAttribute(attr);
            if (v && !v.startsWith("data:") && !v.startsWith("#")) im.removeAttribute(attr);
          }
        });
        const svgStr = new XMLSerializer().serializeToString(svgClone).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");
        const svgUrl = URL.createObjectURL(new Blob([svgStr], { type: "image/svg+xml;charset=utf-8" }));
        try {
          const svgImg = await new Promise((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(rasterErr);
            el.src = svgUrl;
          });
          const { canvas, width, height } = scaleToCanvas(svgImg, Math.max(1, Math.round(svgRect.width)), Math.max(1, Math.round(svgRect.height)), maxEdge, bg);
          const dataUrl = encodeCanvas(canvas, quality);
          return { ok: true, result: { dataUrl, width, height, mode: "svg-stage", ms: Date.now() - started }, logs: [], ms: Date.now() - started };
        } finally {
          URL.revokeObjectURL(svgUrl);
        }
      }
    } catch (err) {
      return { ok: false, error: formatError(err), logs: [], ms: Date.now() - started };
    }
  }

  window.__wandeskScreenshot = captureScreenshot;

  const CUA_KEY_MAP = {
    enter: "Enter", return: "Enter", tab: "Tab", esc: "Escape", escape: "Escape",
    backspace: "Backspace", delete: "Delete", space: " ",
    up: "ArrowUp", arrowup: "ArrowUp", down: "ArrowDown", arrowdown: "ArrowDown",
    left: "ArrowLeft", arrowleft: "ArrowLeft", right: "ArrowRight", arrowright: "ArrowRight",
    home: "Home", end: "End", pageup: "PageUp", pagedown: "PageDown",
    ctrl: "Control", control: "Control", cmd: "Meta", meta: "Meta", super: "Meta",
    alt: "Alt", option: "Alt", shift: "Shift",
  };

  function normKey(raw) {
    const s = String(raw || "");
    return CUA_KEY_MAP[s.toLowerCase()] || s;
  }

  function dispatchPointer(el, type, x, y, button = 0, detail = 1, buttons = 1) {
    if (!el) return;
    const init = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button, buttons, detail, pointerId: 1, pointerType: "mouse", isPrimary: true };
    if (!el.dispatchEvent(new PointerEvent(type, init))) return false;
    const mouseType = type.replace("pointer", "mouse");
    return el.dispatchEvent(new MouseEvent(mouseType, init));
  }

  function focusNearest(el) {
    if (!el || typeof el.closest !== "function") return;
    const focusable = el.closest("input, textarea, select, button, a[href], [contenteditable], [tabindex], canvas");
    if (focusable && typeof focusable.focus === "function") {
      try { focusable.focus({ preventScroll: true }); } catch {}
    }
  }

  function insertTextIntoActive(text) {
    const el = document.activeElement;
    if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) {
      if (el.disabled || el.readOnly || el.type === "password" || el.selectionStart === null) throw new Error("Cannot type in this field.");
      // Canvas editors consume beforeinput while the old selection is still intact.
      const original = el.value;
      const before = new InputEvent("beforeinput", { bubbles: true, cancelable: true, data: text, inputType: "insertText" });
      if (!el.dispatchEvent(before)) {
        if (el.value === original && text) throw new Error("The editor did not accept the text.");
        return;
      }
      const start = typeof el.selectionStart === "number" ? el.selectionStart : el.value.length;
      const end = typeof el.selectionEnd === "number" ? el.selectionEnd : el.value.length;
      const next = el.value.slice(0, start) + text + el.value.slice(end);
      const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (setter) setter.call(el, next);
      else el.value = next;
      try { el.setSelectionRange(start + text.length, start + text.length); } catch {}
      try { el.dispatchEvent(new InputEvent("input", { bubbles: true, data: text, inputType: "insertText" })); } catch { el.dispatchEvent(new Event("input", { bubbles: true })); }
      return;
    }
    if (el?.isContentEditable) {
      if (document.execCommand("insertText", false, text)) return;
      throw new Error("The editor did not accept the text.");
    }
    if (!el || el === document.body || el === document.documentElement || el.matches("button, select, a[href]")) {
      throw new Error("No editable field is focused. Click the text area first.");
    }
    // A grid owns range paste. Give it the whole block without reading or
    // changing the system clipboard. Never flatten cells into one field.
    if (/[\t\r\n]/.test(text)) {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", text);
      const paste = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData });
      if (!el.dispatchEvent(paste)) return;
      throw new Error("This control does not accept a block of text.");
    }
    // A grid may consume the first key to open a cell editor. Do not keep
    // dispatching the rest to the grid, or it will silently drop characters.
    let offset = 0;
    for (const ch of text) {
      const evInit = { bubbles: true, cancelable: true, key: ch };
      const handled = !el.dispatchEvent(new KeyboardEvent("keydown", evInit));
      el.dispatchEvent(new KeyboardEvent("keyup", evInit));
      if (document.activeElement !== el) {
        const next = document.activeElement;
        if (!next?.matches("input,textarea") && !next?.isContentEditable)
          throw new Error("Focus changed during typing. Check the current editor.");
        const rest = text.slice(offset + (handled ? ch.length : 0));
        if (rest) insertTextIntoActive(rest);
        return;
      }
      if (!handled) throw new Error("The selected control does not accept text.");
      offset += ch.length;
    }
  }

  async function executeCuaAction(act) {
    const started = Date.now();
    try {
      const type = String(act?.type || "");
      const x = Number(act?.x ?? 0);
      const y = Number(act?.y ?? 0);
      const btn = act?.button === "right" ? 2 : act?.button === "middle" ? 1 : 0;

      if (type === "move") {
        const el = document.elementFromPoint(x, y) || document.body;
        dispatchPointer(el, "pointermove", x, y, 0, 0, 0);
      } else if (type === "click" || type === "double_click") {
        const el = document.elementFromPoint(x, y) || document.body;
        dispatchPointer(el, "pointermove", x, y, 0, 0, 0);
        if (dispatchPointer(el, "pointerdown", x, y, btn, 1, 1)) focusNearest(el);
        dispatchPointer(el, "pointerup", x, y, btn, 1, 0);
        if (btn === 2) {
          el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }));
        } else {
          el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: btn, detail: 1 }));
          if (type === "double_click") {
            dispatchPointer(el, "pointerdown", x, y, btn, 2, 1);
            dispatchPointer(el, "pointerup", x, y, btn, 2, 0);
            el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: btn, detail: 2 }));
            el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: btn, detail: 2 }));
          }
        }
      } else if (type === "drag") {
        const pts = Array.isArray(act?.path) ? act.path : [];
        if (pts.length >= 2) {
          const p0 = pts[0];
          const el0 = document.elementFromPoint(p0.x, p0.y) || document.body;
          dispatchPointer(el0, "pointerdown", p0.x, p0.y, 0, 1, 1);
          for (let i = 1; i < pts.length; i++) {
            const p = pts[i];
            const el = document.elementFromPoint(p.x, p.y) || el0;
            dispatchPointer(el, "pointermove", p.x, p.y, 0, 0, 1);
          }
          const pn = pts[pts.length - 1];
          const eln = document.elementFromPoint(pn.x, pn.y) || el0;
          dispatchPointer(eln, "pointerup", pn.x, pn.y, 0, 1, 0);
        }
      } else if (type === "scroll") {
        const el = document.elementFromPoint(x, y) || document.body;
        const dx = Number(act?.scroll_x ?? 0);
        const dy = Number(act?.scroll_y ?? 0);
        const ev = new WheelEvent("wheel", { bubbles: true, cancelable: true, clientX: x, clientY: y, deltaX: dx, deltaY: dy });
        el.dispatchEvent(ev);
        if (!ev.defaultPrevented) {
          let cur = el;
          while (cur && cur !== document.documentElement) {
            if (cur.scrollHeight > cur.clientHeight + 2 || cur.scrollWidth > cur.clientWidth + 2) {
              cur.scrollBy(dx, dy);
              break;
            }
            cur = cur.parentElement;
          }
        }
      } else if (type === "type") {
        insertTextIntoActive(String(act?.text ?? ""));
      } else if (type === "keypress") {
        const rawKeys = Array.isArray(act?.keys) ? act.keys.map(normKey) : [];
        const mods = {
          ctrlKey: rawKeys.includes("Control"),
          metaKey: rawKeys.includes("Meta"),
          shiftKey: rawKeys.includes("Shift"),
          altKey: rawKeys.includes("Alt"),
        };
        const mainKey = rawKeys.find((k) => !["Control", "Meta", "Shift", "Alt"].includes(k)) || rawKeys[0] || "";
        const target = document.activeElement || document.body;
        if (mainKey) {
          const evInit = { bubbles: true, cancelable: true, key: mainKey, ...mods };
          const unhandled = target.dispatchEvent(new KeyboardEvent("keydown", evInit));
          if (unhandled && mainKey === "Enter" && (target.tagName === "TEXTAREA" || target.isContentEditable)) {
            insertTextIntoActive("\n");
          } else if (unhandled && (mainKey === "Backspace" || mainKey === "Delete") &&
              !mods.ctrlKey && !mods.metaKey && !mods.altKey &&
              (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
            if (target.readOnly || target.disabled || target.type === "password") throw new Error("Cannot edit this field.");
            document.execCommand(mainKey === "Backspace" ? "delete" : "forwardDelete");
          } else if (unhandled && (mods.ctrlKey || mods.metaKey) && mainKey.toLowerCase() === "a") {
            if (typeof target.select === "function") target.select();
            else if (target.isContentEditable) document.execCommand("selectAll");
          }
          target.dispatchEvent(new KeyboardEvent("keyup", evInit));
        }
      } else if (type === "wait") {
        await new Promise((r) => setTimeout(r, Math.min(Number(act?.ms) || 600, 3000)));
      }
      return { ok: true, result: { type }, logs: [], ms: Date.now() - started };
    } catch (err) {
      return { ok: false, error: formatError(err), logs: [], ms: Date.now() - started };
    }
  }

  window.__wandeskCua = executeCuaAction;

  window.__wandeskRun = function wandeskRun(options) {
    const task = runQueue.then(() => executeOnce(options || {}));
    runQueue = task.catch(() => {});
    return task;
  };

  window.__wandeskRunCancel = function wandeskRunCancel(callId) {
    const ac = activeControllers.get(callId);
    if (ac) {
      const err = new Error("Execution cancelled by user");
      err.name = "AbortError";
      ac.abort(err);
    }
  };
})();
