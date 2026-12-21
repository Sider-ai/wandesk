// Wandesk 2.0 Native App SDK (window.wandesk)
// 纯净的 AI 驱动云桌面应用 SDK：提供文件、KV、原子 AI 任务、10 语言本地化与应用内代码执行（wandesk.app.expose）。
(() => {
  if (window.wandesk && window.wandesk.__sdk) return;

  const params = new URLSearchParams(window.location.search);
  const APP_ID = params.get("wandesk_app") || window.location.pathname.split("/").filter(Boolean)[1] || "app";
  const runtimeBase = new URL(".", document.currentScript.src);
  const appBase = location.pathname.match(/^\/apps\/[^/]+\/r\/[^/]+\//)?.[0] || `/apps/${APP_ID}/`;
  const INITIAL_FILE = params.get("wandesk_file") || "";
  const HOST_ORIGIN = document.referrer ? new URL(document.referrer).origin : null;

  if (HOST_ORIGIN && window.parent !== window) {
    const notifyFocus = () => window.parent.postMessage({ __wandesk_focus: true }, HOST_ORIGIN);
    window.addEventListener("pointerdown", notifyFocus, { capture: true, passive: true });
  }

  if (!APP_ID.startsWith("u-") && /^\/apps\/[^/]+\/r\/[a-f0-9]{64}\//.test(appBase) && "serviceWorker" in navigator) {
    const cacheVisited = async () => {
      await navigator.serviceWorker.register(`/apps/${APP_ID}/offline-worker.js`);
      const registration = await navigator.serviceWorker.ready;
      const paths = performance.getEntriesByType("resource").map(entry => new URL(entry.name, location.href))
        .filter(url => url.origin === location.origin && url.pathname.startsWith(appBase))
        .map(url => url.pathname + url.search);
      registration.active?.postMessage({type:"visited",paths});
    };
    const start = () => void cacheVisited().catch(() => {});
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, {once:true});
  }

  function normalizeLang(raw) {
    if (!raw) return "en";
    const s = String(raw).trim();
    const lower = s.toLowerCase();
    if (lower === "zh" || lower === "zh-cn" || lower === "zh-hans" || lower === "zh-sg") return "zh-CN";
    if (lower === "zh-tw" || lower === "zh-hk" || lower === "zh-mo" || lower === "zh-hant") return "zh-TW";
    if (lower.startsWith("en")) return "en";
    if (lower.startsWith("ja")) return "ja";
    if (lower.startsWith("ko")) return "ko";
    if (lower.startsWith("es")) return "es";
    if (lower.startsWith("fr")) return "fr";
    if (lower.startsWith("de")) return "de";
    if (lower.startsWith("pt")) return "pt";
    if (lower.startsWith("ru")) return "ru";
    return "en";
  }

  let currentLang = normalizeLang(params.get("lang") || navigator.language || "en");

  let seq = 0;
  const pending = new Map();
  const launchCallbacks = [];
  const langCallbacks = [];
  let signedIn = params.get("wandesk_signed_in") === "1";
  let closeHandler = null;
  let closing = false;

  function rpc(method, payload = {}, transfer = [], execution) {
    return new Promise((resolve, reject) => {
      if (!HOST_ORIGIN || window.parent === window) {
        reject(new Error("Wandesk Desktop host is not available"));
        return;
      }
      const id = `wd_${++seq}_${Date.now()}`;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`RPC timeout: ${method}`));
      }, 120000);
      pending.set(id, { resolve, reject, timer });
      window.parent.postMessage(
        { __wandesk_rpc: true, id, appId: APP_ID, method, payload, execution },
        HOST_ORIGIN,
        transfer,
      );
    });
  }

  async function toBytes(data) {
    if (data == null) return new Uint8Array(0);
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (typeof Blob !== "undefined" && data instanceof Blob) {
      return new Uint8Array(await data.arrayBuffer());
    }
    if (typeof data === "string") {
      return new TextEncoder().encode(data);
    }
    return new TextEncoder().encode(JSON.stringify(data));
  }

  const revisions = new Map();
  const resolveFilePath = path => String(path).startsWith("/") ? String(path) : "/Apps/"+APP_ID+"/"+String(path);
  const fileKey = path => "/" + String(path).replace(/\\/g, "/").split("/").filter(part => part && part !== ".").join("/");
  function wrapFsItem(entry, filesystem) {
    if (!entry) return null;
    return {
      uid: entry.id,
      id: entry.id,
      revision: entry.revision,
      name: entry.name || entry.path.split("/").pop() || "",
      path: entry.path,
      is_dir: !!entry.is_dir,
      size: entry.size || 0,
      modified: entry.mtime ? Math.floor(entry.mtime / 1000) : Math.floor(Date.now() / 1000),
      created: entry.ctime ? Math.floor(entry.ctime / 1000) : Math.floor(Date.now() / 1000),
      async read() {
        return (filesystem || wandesk.fs).read(entry.path);
      },
      async text() {
        const blob = await (filesystem || wandesk.fs).read(entry.path);
        return blob.text();
      },
      async arrayBuffer() {
        const blob = await (filesystem || wandesk.fs).read(entry.path);
        return blob.arrayBuffer();
      },
      async write(content, options) {
        return (filesystem || wandesk.fs).write(entry.path, content, options);
      },
    };
  }

  // --- 工业级多语言词典引擎（10 语言热切换，支持共享词典+应用词典、大小写/快捷键/标点/拆分 Ribbon 节点与属性监听，严格避开用户编辑区） ---
  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "CODE", "PRE", "TEXTAREA", "SVG", "MATH", "CANVAS"]);
  const SKIP_ATTR_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "CODE", "PRE", "SVG", "MATH", "CANVAS"]);
  const I18N_ATTRS = ["placeholder", "data-placeholder", "title", "aria-label", "data-tooltip", "data-tip"];
  let activeDict = null;
  let lowerDict = null;
  let templateRules = [];
  let origTitle = null;
  const origText = new WeakMap();
  const origAttrs = new WeakMap();
  const lastWrittenAttrs = new WeakMap();
  const origRibbon = new WeakMap();
  const dictCache = new Map();
  let observer = null;
  let translating = false;

  function isEditable(el) {
    if (!el || el.nodeType !== 1) return false;
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (el.tagName === "INPUT") {
      const t = (el.type || "").toLowerCase();
      return t !== "button" && t !== "submit" && t !== "reset";
    }
    if (el.isContentEditable) return true;
    if (
      el.closest?.(
        '[contenteditable="true"], .ProseMirror, .monaco-editor, .cm-content, [data-no-i18n], .doc-page, .page-content, .cell-editor, .formula-input',
      )
    ) {
      return true;
    }
    return false;
  }

  function directHit(key) {
    if (!activeDict || !key) return null;
    if (activeDict[key]) return activeDict[key];
    if (lowerDict) {
      const hit = lowerDict[key.toLowerCase()];
      if (hit) return hit;
    }
    return null;
  }

  function lookup(raw) {
    if (typeof raw !== "string") return null;
    const norm = raw.replace(/\s+/g, " ").trim();
    if (!norm || norm.length > 180) return null;
    if (!activeDict) return null;

    // 1. 精确 / 忽略大小写匹配
    const exact = directHit(norm);
    if (exact) return preserveEdges(raw, exact);

    // 2. 尾部标点剥离（… / ... / : / ? / !）
    const punc = norm.match(/^(.+?)(\s*(?:\.{3}|…|:|\?|!))$/);
    if (punc) {
      const hit = directHit(punc[1].trim());
      if (hit) return preserveEdges(raw, `${hit}${punc[2]}`);
    }

    // 3. 快捷键括号后缀（如 "Save (Ctrl+S)" / "Bold (⌘B)"）
    const kbd = norm.match(
      /^(.+?)(\s*\([^)]*(?:Ctrl|Cmd|Alt|Shift|Meta|Opt|⌘|⌥|⇧|⌃|Enter|Esc|Tab|Del|Backspace|Space|F\d+)[^)]*\))$/i,
    );
    if (kbd) {
      const hit = directHit(kbd[1].trim());
      if (hit) return preserveEdges(raw, `${hit}${kbd[2]}`);
    }

    // 4. 计数括号后缀（如 "All (12)" / "Comments (3)"）
    const cnt = norm.match(/^(.+?)(\s*\(\d+\))$/);
    if (cnt) {
      const hit = directHit(cnt[1].trim());
      if (hit) return preserveEdges(raw, `${hit}${cnt[2]}`);
    }

    // 5. "Label: value" 键值形式（如 "Zoom: 100%" / "Font: Arial"）
    const kv = norm.match(/^([A-Za-z][A-Za-z0-9 /&\-]{1,36}):\s+(.+)$/);
    if (kv) {
      const hitKey = directHit(kv[1].trim());
      if (hitKey) {
        const hitVal = directHit(kv[2].trim()) || kv[2];
        return preserveEdges(raw, `${hitKey}: ${hitVal}`);
      }
    }

    // 6. 带变量占位符模板匹配（如 "Save “{0}” before closing?" -> "关闭前保存「{0}」吗？"）
    if (templateRules.length) {
      for (const rule of templateRules) {
        const m = norm.match(rule.re);
        if (m) {
          const out = rule.tpl.replace(/\{(\d+)\}/g, (_, idx) => {
            const val = m[Number(idx) + 1] ?? "";
            return directHit(val.trim()) || val;
          });
          return preserveEdges(raw, out);
        }
      }
    }

    return null;
  }

  function preserveEdges(raw, translated) {
    const lead = raw.match(/^\s*/)?.[0] || "";
    const trail = raw.match(/\s*$/)?.[0] || "";
    return `${lead}${translated}${trail}`;
  }

  function translateRibbonLabel(el) {
    if (!el || !el.classList?.contains("ribbon-large-label")) return false;
    if (!origRibbon.has(el)) {
      const caret = el.querySelector(".ribbon-caret");
      const clone = el.cloneNode(true);
      clone.querySelectorAll?.(".ribbon-caret").forEach((n) => n.remove());
      origRibbon.set(el, {
        text: (clone.textContent || "").replace(/\s+/g, " ").trim(),
        hasCaret: !!caret,
      });
    }
    const saved = origRibbon.get(el);
    if (!saved?.text) return false;
    const translated = activeDict ? lookup(saved.text) : saved.text;
    const target = translated || saved.text;
    const curClone = el.cloneNode(true);
    curClone.querySelectorAll?.(".ribbon-caret").forEach((n) => n.remove());
    if ((curClone.textContent || "").replace(/\s+/g, " ").trim() === target) return true;
    el.textContent = target;
    if (saved.hasCaret) {
      const sp = document.createElement("span");
      sp.className = "ribbon-caret";
      sp.setAttribute("aria-hidden", "true");
      el.appendChild(sp);
    }
    return true;
  }

  const lastWrittenText = new WeakMap();
  function translateTextNode(node) {
    const parent = node.parentElement;
    if (!parent || isEditable(parent)) return;
    if (parent.closest?.(".ribbon-large-label")) return;
    const cur = node.nodeValue || "";
    // 区分 SDK 上次写入的译文与应用主动更新的新原文，避免回写旧状态
    if (!origText.has(node) || (lastWrittenText.has(node) && lastWrittenText.get(node) !== cur)) {
      origText.set(node, cur);
    }
    const src = origText.get(node);
    if (!activeDict) {
      lastWrittenText.set(node, src);
      if (cur !== src) node.nodeValue = src;
      return;
    }
    const next = lookup(src) ?? src;
    lastWrittenText.set(node, next);
    if (cur !== next) node.nodeValue = next;
  }

  function translateElementAttrs(el) {
    if (!el || el.nodeType !== 1 || SKIP_ATTR_TAGS.has(el.tagName)) return;
    if (el.classList?.contains("ribbon-large-label")) {
      translateRibbonLabel(el);
    }
    let saved = origAttrs.get(el);
    let written = lastWrittenAttrs.get(el);
    for (const attr of I18N_ATTRS) {
      const current = el.getAttribute(attr);
      if (current === null) {
        if (saved) delete saved[attr];
        if (written) delete written[attr];
        continue;
      }
      if (!saved) origAttrs.set(el, saved = {});
      if (!written) lastWrittenAttrs.set(el, written = {});
      if (written[attr] !== current) saved[attr] = current;
      const next = lookup(saved[attr]) ?? saved[attr];
      written[attr] = next;
      if (current !== next) el.setAttribute(attr, next);
    }
    if (el.tagName === "INPUT") {
      const t = (el.type || "").toLowerCase();
      if (t === "button" || t === "submit" || t === "reset") {
        let saved = origAttrs.get(el);
        if (!saved) {
          saved = {};
          origAttrs.set(el, saved);
        }
        if (!("value" in saved)) saved.value = el.value;
        const src = saved.value;
        const next = activeDict ? lookup(src) : src;
        if (next && el.value !== next) el.value = next;
      }
    }
  }

  function walkAndTranslate(root) {
    if (!root) return;
    translating = true;
    try {
      if (root.nodeType === 3) {
        translateTextNode(root);
        return;
      }
      if (root.nodeType !== 1 && root.nodeType !== 9) return;
      if (root.nodeType === 1) translateElementAttrs(root);
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      let cur;
      while ((cur = walker.nextNode())) {
        if (cur.nodeType === 3) translateTextNode(cur);
        else if (cur.nodeType === 1) translateElementAttrs(cur);
      }
    } finally {
      translating = false;
    }
  }

  function ensureObserver() {
    if (observer || !document.body) return;
    observer = new MutationObserver((mutations) => {
      if (translating || !activeDict) return;
      for (const m of mutations) {
        if (m.type === "characterData") {
          translateTextNode(m.target);
        } else if (m.type === "attributes" && m.target?.nodeType === 1) {
          translateElementAttrs(m.target);
        } else if (m.type === "childList") {
          for (const node of m.addedNodes) walkAndTranslate(node);
        }
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: I18N_ATTRS,
    });
  }

  const localeHashes = "__WANDESK_LOCALE_HASHES__";
  function loadSharedDict(lang) {
    if (!Object.hasOwn(localeHashes, lang)) return Promise.resolve(null);
    return fetch(new URL(`locales/${encodeURIComponent(lang)}.json?v=${localeHashes[lang]}`,runtimeBase), { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => {
        if (!raw || typeof raw !== "object") return null;
        const lower = {};
        for (const [k, v] of Object.entries(raw)) {
          if (typeof v === "string" && v.trim()) {
            const lk = k.trim().toLowerCase();
            if (!(lk in lower)) lower[lk] = v.trim();
          }
        }
        return Object.keys(raw).length ? { exact: raw, lower } : null;
      })
      .catch(() => null);
  }

  function compileTemplates(dict) {
    const rules = [];
    if (!dict) return rules;
    for (const k in dict) {
      if (!k.includes("{0}")) continue;
      const tpl = dict[k];
      if (typeof tpl !== "string" || !tpl.trim()) continue;
      const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\{(\d+)\\\}/g, "(.+?)");
      try {
        rules.push({ re: new RegExp(`^${escaped}$`), tpl: tpl.trim() });
      } catch {}
    }
    return rules;
  }

  async function loadMergedDict(lang) {
    if (dictCache.has(lang)) return dictCache.get(lang);
    const enc = encodeURIComponent(lang);
    const [shared, appOnly] = await Promise.all([
      loadSharedDict(lang),
      fetch(`${appBase}locales/${enc}.json`, { credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);
    let entry = null;
    if (shared && appOnly && typeof appOnly === "object") {
      const exact = Object.assign(Object.create(shared.exact), appOnly);
      const lower = Object.create(shared.lower);
      for (const [k, v] of Object.entries(appOnly)) {
        if (typeof v === "string" && v.trim()) {
          lower[k.trim().toLowerCase()] = v.trim();
        }
      }
      entry = { exact, lower, templates: compileTemplates(exact) };
    } else if (shared) {
      entry = { ...shared, templates: compileTemplates(shared.exact) };
    } else if (appOnly && typeof appOnly === "object" && Object.keys(appOnly).length) {
      const lower = {};
      for (const [k, v] of Object.entries(appOnly)) {
        if (typeof v === "string" && v.trim()) {
          const lk = k.trim().toLowerCase();
          if (!(lk in lower)) lower[lk] = v.trim();
        }
      }
      entry = { exact: appOnly, lower, templates: compileTemplates(appOnly) };
    }
    dictCache.set(lang, entry);
    return entry;
  }

  async function applyLanguage(lang, { fromHost = false } = {}) {
    const nextLang = normalizeLang(lang);
    const prevLang = currentLang;
    currentLang = nextLang;
    document.documentElement.lang = currentLang;
    for (const cb of langCallbacks) {
      try { cb(currentLang); } catch {}
    }

    // Sandboxed mini-apps bundle their dictionaries and handle language changes themselves.
    if (APP_ID.startsWith("u-")) return;

    // Spreadsheet renders both Chinese variants from its ICU catalogs.
    if (APP_ID === "spreadsheet") {
      const nativeLocale = (value) => value === "zh-CN" ? "zh-Hans" : value === "zh-TW" ? "zh-Hant" : null;
      const selected = nativeLocale(nextLang);
      const urlLang = new URLSearchParams(window.location.search).get("lang");
      if (fromHost && selected !== nativeLocale(prevLang)) {
        const url = new URL(window.location.href);
        url.searchParams.set("lang", selected || nextLang);
        window.location.replace(url.toString());
        return;
      }
      if (selected && (urlLang === selected || urlLang === nextLang)) {
        activeDict = null;
        lowerDict = null;
        templateRules = [];
        return;
      }
    }

    if (origTitle === null) origTitle = document.title;

    if (currentLang === "en") {
      activeDict = null;
      lowerDict = null;
      templateRules = [];
      if (origTitle) document.title = origTitle;
      if (document.body) walkAndTranslate(document.body);
      return;
    }

    if (document.body) ensureObserver();
    const bundle = await loadMergedDict(currentLang);
    if (currentLang !== nextLang) return;
    if (bundle) {
      activeDict = bundle.exact;
      lowerDict = bundle.lower;
      templateRules = bundle.templates || [];
      if (origTitle) {
        document.title = lookup(origTitle) ?? origTitle;
      }
      if (document.body) {
        walkAndTranslate(document.body);
        ensureObserver();
      }
    }
  }

  function fileSystem(callId, sessionId) {
    let step = 0;
    const fileRpc = (method,payload) => rpc(method,payload,[],callId ? {call_id:callId,session_id:sessionId,step:++step} : undefined);
    return {
      appData: "/Apps/" + APP_ID,
      async read(filePath) {
        filePath = resolveFilePath(filePath);
        const res = await fileRpc("fs.read", { path: filePath });
        revisions.set(fileKey(filePath), res.revision);
        const bytes = res.bytes instanceof Uint8Array ? res.bytes : new Uint8Array(res.bytes || []);
        return new Blob([bytes], { type: res.type || "application/octet-stream" });
      },
      async write(filePath, data = "", options = {}) {
        filePath = resolveFilePath(filePath);
        const body = data instanceof Blob ? data : new Blob([await toBytes(data)]);
        const entry = await fileRpc("fs.write", { path: String(filePath), body, options: {
          ...options, baseRevision: options.baseRevision ?? (options.dedupeName ? undefined : revisions.get(fileKey(filePath))),
          operationId: options.operationId || crypto.randomUUID(), contentType: body.type,
        }});
        revisions.set(fileKey(entry.path), entry.revision);
        return wrapFsItem(entry,this);
      },
      async readdir(dirPath = "/") {
        const res = await fileRpc("fs.list", { path: resolveFilePath(dirPath || "/") });
        return (res.items || []).map(entry=>wrapFsItem(entry,this));
      },
      async stat(targetPath) {
        return wrapFsItem(await fileRpc("fs.stat", { path: resolveFilePath(targetPath) }),this);
      },
      async mkdir(dirPath, options = {}) {
        return wrapFsItem(await fileRpc("fs.mkdir", { path: resolveFilePath(dirPath), options }),this);
      },
      async rename(srcPath, newNameOrPath) {
        srcPath = resolveFilePath(srcPath);
        const target = String(newNameOrPath).includes("/")
          ? String(newNameOrPath)
          : `${String(srcPath).replace(/\/[^/]+$/, "")}/${newNameOrPath}`;
        return this.move(srcPath, target);
      },
      async move(srcPath, dstPath) {
        const from = resolveFilePath(srcPath);
        const entry = await fileRpc("fs.rename", { from, to: resolveFilePath(dstPath) });
        revisions.delete(fileKey(from));
        revisions.set(fileKey(entry.path), entry.revision);
        return wrapFsItem(entry,this);
      },
      async copy(srcPath, dstPath) {
        const entry = await fileRpc("fs.copy", { from: resolveFilePath(srcPath), to: resolveFilePath(dstPath) });
        revisions.set(fileKey(entry.path), entry.revision);
        return wrapFsItem(entry,this);
      },
      async delete(targetPath, options = {}) {
        const path = resolveFilePath(targetPath);
        const result = await fileRpc("fs.delete", { path, recursive: !!options.recursive });
        const key = fileKey(path);
        for (const cached of revisions.keys()) {
          if (cached === key || cached.startsWith(key + "/")) revisions.delete(cached);
        }
        return result;
      },
      async getReadURL(filePath) {
        const blob = await this.read(filePath);
        return URL.createObjectURL(blob);
      },
    };
  }

  // --- Wandesk 原生 SDK ---
  const wandesk = {
    __sdk: true,
    version: "2.0",
    env: "app",
    appID: APP_ID,
    exit: () => rpc("ui.exit"),
    get lang() {
      return currentLang;
    },
    randName(ext = "") {
      const id = Math.random().toString(36).slice(2, 10);
      return ext ? `file-${id}.${ext.replace(/^\./, "")}` : `file-${id}`;
    },
    contacts: { directory: cursor => rpc("contacts.directory", {cursor}) },
    mail: { send: (message,recipients) => rpc("mail.send",{message,recipients}) },
    auth: {
      isSignedIn() { return signedIn; },
      /** @returns {Promise<import("../shared/apps/contracts").AppProfile|null>} */
      async getUser() {
        const user = await rpc("auth.getUser");
        signedIn = !!user;
        return user;
      },
      /** @param {import("../shared/apps/contracts").LoginOptions} [options] */
      async signIn({ scopes = [], connect = false } = {}) {
        const user = await rpc("auth.signIn", { scopes, connect });
        signedIn = !!user;
        return user;
      },
      async signOut() {
        await rpc("auth.signOut");
        signedIn = false;
      },
    },
    fs: fileSystem(),
    net: {
      async fetch(url, init = {}) {
        const method = String(init.method || "GET").toUpperCase();
        const headers = new Headers(init.headers);
        let body = init.body;
        if (body instanceof URLSearchParams) {
          body = body.toString();
          if (!headers.has("content-type"))
            headers.set("content-type", "application/x-www-form-urlencoded;charset=UTF-8");
        }
        if (body != null && typeof body !== "string")
          throw new TypeError("Expected text or URLSearchParams");
        const result = await rpc("net.fetch", {
          url: String(url), method, headers: Object.fromEntries(headers), body,
        });
        const empty = method === "HEAD" || [204, 205, 304].includes(result.status);
        const response = new Response(empty ? null : result.body, result);
        return Object.defineProperties(response, {
          url: { value: result.url },
          redirected: { value: result.redirected },
        });
      },
    },
    db: {
      createTable: (table, fields, indexes = []) => rpc("db.request", { action: "createTable", table, fields, indexes }),
      scope: () => rpc("db.request", { action: "scope" }),
      transaction: operations => rpc("db.request", { action: "transaction", operations }),
      select: (table, options = {}) => rpc("db.request", { action: "select", table, options }),
      insert: (table, values) => rpc("db.request", { action: "insert", table, values }),
      update: (table, { id, revision }, values) => rpc("db.request", { action: "update", table, id, revision, values }),
      delete: (table, { id, revision }) => rpc("db.request", { action: "delete", table, id, revision }),
    },
    kv: {
      async get(key) {
        return rpc("kv.get", { key });
      },
      async set(key, value) {
        await rpc("kv.set", { key, value });
        return true;
      },
      async del(key) {
        await rpc("kv.del", { key });
        return true;
      },
      async list(pattern = "", returnValues = false) {
        if (pattern && typeof pattern === "object" && !Array.isArray(pattern)) {
          const { pattern: prefix, returnValues: values, limit, cursor, reverse } = pattern;
          return rpc("kv.list", { prefix, values, limit, cursor, reverse, paged: true });
        }
        const prefix = typeof pattern === "string" ? pattern : "";
        const values = typeof pattern === "boolean" ? pattern : !!returnValues;
        return rpc("kv.list", { prefix, values });
      },
      async flush() {
        await rpc("kv.flush");
        return true;
      },
      async incr(key, amount = 1) {
        return rpc("kv.incr", { key, delta: amount });
      },
      async decr(key, amount = 1) {
        return rpc("kv.incr", { key, delta: amount, subtract: true });
      },
      async update(key, patch) {
        const k = key;
        const cur = await this.get(k);
        let doc = {};
        if (cur && typeof cur === "object" && !Array.isArray(cur)) doc = { ...cur };
        else if (typeof cur === "string") {
          try {
            const parsed = JSON.parse(cur);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) doc = parsed;
          } catch {}
        }
        if (patch && typeof patch === "object") {
          for (const [rawPath, val] of Object.entries(patch)) {
            const parts = String(rawPath).split(".").filter(Boolean);
            if (!parts.length || parts.some((p) => p === "__proto__" || p === "constructor" || p === "prototype")) continue;
            let node = doc;
            for (let i = 0; i < parts.length - 1; i++) {
              const seg = parts[i];
              if (!node[seg] || typeof node[seg] !== "object" || Array.isArray(node[seg])) node[seg] = {};
              node = node[seg];
            }
            node[parts[parts.length - 1]] = val;
          }
        }
        await this.set(k, doc);
        return doc;
      },
      async remove(key, ...rawPaths) {
        const k = key;
        const cur = await this.get(k);
        let doc = {};
        if (cur && typeof cur === "object" && !Array.isArray(cur)) doc = { ...cur };
        else if (typeof cur === "string") {
          try {
            const parsed = JSON.parse(cur);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) doc = parsed;
          } catch {}
        }
        const paths = rawPaths.flat().filter((p) => typeof p === "string");
        for (const rawPath of paths) {
          const parts = rawPath.split(".").filter(Boolean);
          if (!parts.length || parts.some((p) => p === "__proto__" || p === "constructor" || p === "prototype")) continue;
          let node = doc;
          for (let i = 0; i < parts.length - 1; i++) {
            const seg = parts[i];
            if (!node[seg] || typeof node[seg] !== "object") { node = null; break; }
            node = node[seg];
          }
          if (node) delete node[parts[parts.length - 1]];
        }
        await this.set(k, doc);
        return doc;
      },
      async add(key, value) {
        const k = key;
        const cur = await this.get(k);
        let list = [];
        if (Array.isArray(cur)) list = [...cur];
        else if (typeof cur === "string") {
          try {
            const parsed = JSON.parse(cur);
            if (Array.isArray(parsed)) list = parsed;
          } catch {}
        }
        if (Array.isArray(value)) list.push(...value);
        else list.push(value);
        await this.set(k, list);
        return list;
      },
      async expire(key, seconds) {
        if (Number(seconds) <= 0) {
          await this.del(key);
        }
        return true;
      },
      async expireAt(key, timestamp) {
        const ts = Number(timestamp);
        const ms = ts > 1e12 ? ts : ts * 1000;
        if (Number.isFinite(ms) && ms <= Date.now()) {
          await this.del(key);
        }
        return true;
      },
    },
    // 应用原子 AI 任务：自动写入 D1 任务管理器，绝不混入 AI 助理对话
    ai: {
      async run(options = {}) {
        const payload = Array.isArray(options.messages)
          ? { app_id: APP_ID, title: options.title, messages: options.messages, system: options.system }
          : { app_id: APP_ID, title: options.title, prompt: String(options.prompt || ""), system: options.system };
        const res = await rpc("ai.chat", {...payload, request_id:options.request_id || crypto.randomUUID()});
        const text = res.text || "";
        return {
          task_id: res.task_id,
          text,
          message: { role: "assistant", content: text },
          billing: res.billing,
          toString() {
            return text;
          },
        };
      },
      async chat(prompt, optionsOrTest, maybeOptions) {
        const opts =
          typeof optionsOrTest === "object" && optionsOrTest !== null
            ? optionsOrTest
            : typeof maybeOptions === "object" && maybeOptions !== null
              ? maybeOptions
              : {};
        const res = await this.run(
          Array.isArray(prompt)
            ? { messages: prompt, request_id: opts.request_id, system: opts.system, title: opts.title }
            : { prompt: String(prompt || ""), request_id: opts.request_id, system: opts.system, title: opts.title },
        );
        if (opts.stream) {
          async function* streamGen() {
            yield { text: res.text };
          }
          return streamGen();
        }
        return res;
      },
    },
    ui: {
      async showOpenFilePicker(options = {}) {
        const res = await rpc("ui.openFilePicker", {
          multiple: !!options.multiple,
          accept: options.accept || "",
        });
        if (!res) throw Object.assign(new Error("Cancelled"), { name: "AbortError" });
        if (options.multiple) return (Array.isArray(res) ? res : [res]).map(entry=>wrapFsItem(entry));
        return wrapFsItem(Array.isArray(res) ? res[0] : res);
      },
      async showSaveFilePicker(content, suggestedName = "Untitled") {
        const bytes = await toBytes(content);
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const entry = await rpc(
          "ui.saveFilePicker",
          { suggestedName: String(suggestedName || "Untitled"), bytes: copy },
          [copy.buffer],
        );
        if (!entry) throw Object.assign(new Error("Cancelled"), { name: "AbortError" });
        revisions.set(fileKey(entry.path), entry.revision);
        return wrapFsItem(entry);
      },
      async showDirectoryPicker() {
        const res = await rpc("ui.openFilePicker", { directory: true });
        if (!res) throw Object.assign(new Error("Cancelled"), { name: "AbortError" });
        return wrapFsItem(res);
      },
      onWindowClose(handler, { background = false } = {}) {
        if (typeof handler !== "function") throw new TypeError("A close handler is required");
        closeHandler = handler;
        // Only opt in for automatic saves that need no further user input.
        return rpc("ui.watchClose", { background });
      },
      setWindowTitle(title) {
        void rpc("ui.setWindowTitle", { title: String(title || "") }).catch(() => {});
      },
      onLaunchedWithItems(cb) {
        if (typeof cb !== "function") return;
        launchCallbacks.push(cb);
        if (INITIAL_FILE) {
          void wandesk.fs.stat(INITIAL_FILE).then(item => cb([item])).catch(err => console.error(err));
        }
      },
      async alert(message) {
        window.alert(String(message ?? ""));
      },
      async prompt(message, defaultValue = "") {
        return window.prompt(String(message ?? ""), String(defaultValue ?? ""));
      },
      async launchApp(appName, args) {
        return rpc("ui.launchApp", { app: String(appName || ""), args });
      },
      async openTaskManager() {
        return rpc("ui.launchApp", { app: "task-manager" });
      },
    },
    i18n: {
      getLang: () => currentLang,
      // Localize defaults before inserting them into editable fields.
      translate: (text) => lookup(text) ?? text,
      setLang: (lang) => applyLanguage(lang),
      onLangChange: (cb) => {
        if (typeof cb === "function") langCallbacks.push(cb);
      },
    },
    app: {
      expose(api) {
        createEditorApi = typeof api === "function" ? api : null;
        exposedApi = createEditorApi ? createEditorApi(wandesk.fs) : api ?? null;
        window.app = exposedApi;
        announceReady(APP_ID);
      },
    },
    apps: {
      async list() { return rpc("apps.list"); },
      async get(id) { return rpc("apps.get", {id: String(id)}); },
    },
    print() {
      window.print();
    },
  };

  window.wandesk = wandesk;

  // --- 应用暴露对象与代码执行接入 ---
  let exposedApi = null;
  let createEditorApi = null;
  let readySent = false;
  let runnerPromise = null;

  function announceReady(appId) {
    const id = appId || APP_ID;
    if (!id || window.parent === window) return;
    readySent = true;
    try {
      window.parent.postMessage({ __wandesk_app_ready: true, appId: id }, HOST_ORIGIN);
    } catch {}
  }

  function loadRunner() {
    if (typeof window.__wandeskRun === "function") return Promise.resolve();
    if (runnerPromise) return runnerPromise;
    runnerPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      const runUrl = new URL("wandesk-run.js", runtimeBase);
      const runVer = "__WANDESK_RUN_VERSION__";
      if (runVer && !runVer.startsWith("__")) runUrl.searchParams.set("v", runVer);
      s.src = runUrl.href;
      s.onload = () => resolve();
      s.onerror = () => {
        runnerPromise = null;
        reject(new Error("Failed to load /apps/wandesk-run.js"));
      };
      (document.head || document.documentElement).appendChild(s);
    });
    return runnerPromise;
  }

  window.addEventListener("message", async (event) => {
    if (event.source !== window.parent) return;
    if (!HOST_ORIGIN || event.origin !== HOST_ORIGIN) return;
    const msg = event.data;
    if (!msg || typeof msg !== "object") return;
    if (typeof msg.__wandesk_granted === "boolean") signedIn = msg.__wandesk_granted;
    if (msg.__wandesk_rpc_res && msg.id && pending.has(msg.id)) {
      const { resolve, reject, timer } = pending.get(msg.id);
      pending.delete(msg.id);
      clearTimeout(timer);
      if (msg.error) reject(Object.assign(new Error(msg.error), {status:msg.status}));
      else resolve(msg.result);
      return;
    }
    if (msg.__wandesk_close_request && closeHandler && !closing) {
      closing = true;
      try { await closeHandler(); }
      catch (error) { console.error(error); }
      finally { closing = false; void rpc("ui.closeReviewed").catch(()=>{}); }
      return;
    }
    if (msg.__wandesk_open_file && msg.path) {
      const item = wrapFsItem({
        name: msg.path.split("/").pop() || "file",
        path: msg.path,
        is_dir: false,
        size: msg.size || 0,
        mtime: Date.now(),
      });
      for (const cb of launchCallbacks) {
        try { cb([item]); } catch {}
      }
      return;
    }
    if (msg.__wandesk_lang && typeof msg.__wandesk_lang === "string") {
      void applyLanguage(msg.__wandesk_lang, { fromHost: true });
      return;
    }
    if (msg.__wandesk_app_ping) {
      if (exposedApi != null || document.readyState === "complete") {
        announceReady(APP_ID);
      }
      return;
    }
    if (msg.__wandesk_file_reload && typeof msg.path === "string") {
      if (exposedApi && typeof exposedApi.reopen === "function") {
        Promise.resolve(exposedApi.reopen(msg.path)).catch(() => {});
      }
      return;
    }
    if (msg.__wandesk_run_cancel && msg.call_id && msg.session_id) {
      window.__wandeskRunCancel?.(msg.call_id);
      return;
    }
    if (!msg.__wandesk_run || !msg.call_id || !msg.session_id) return;
    const reply = (payload) => window.parent.postMessage(
      { __wandesk_run_res: true, call_id: msg.call_id, session_id: msg.session_id, ...payload },
      HOST_ORIGIN,
    );
    try {
      const fs = fileSystem(msg.call_id, msg.session_id);
      const editor = createEditorApi ? createEditorApi(fs) : exposedApi;
      if (msg.action === "__screenshot") {
        await loadRunner();
        const res = await window.__wandeskScreenshot(msg.args || {});
        reply(res);
        return;
      }
      if (msg.action === "__cua") {
        await loadRunner();
        const res = await window.__wandeskCua(msg.args || {});
        reply(res);
        return;
      }
      if (typeof msg.action === "string") {
        const methods = [];
        const seen = new Set(["constructor", "__proto__", "prototype"]);
        for (let obj = editor; obj && obj !== Object.prototype && obj !== Function.prototype;
             obj = Object.getPrototypeOf(obj)) {
          for (const key of Object.getOwnPropertyNames(obj)) {
            if (seen.has(key)) continue;
            seen.add(key);
            if (typeof Object.getOwnPropertyDescriptor(obj, key)?.value === "function") methods.push(key);
          }
        }
        const replyMethod = (value) => {
          const result = JSON.parse(JSON.stringify(value ?? null, (_, item) => {
            if (typeof item === "function") return "[Function " + item.name + "]";
            if (typeof item === "bigint" || typeof item === "symbol") return String(item);
            if (item instanceof Map || item instanceof Set) return [...item];
            if (item instanceof Error) return { name: item.name, message: item.message };
            if (typeof Node !== "undefined" && item instanceof Node) return item.nodeName;
            return item;
          }));
          reply({ ok: true, result });
        };
        if (msg.action === "") reply({ok:true,result:methods});
        else if (methods.includes(msg.action)) {
          const result = await editor[msg.action](...(msg.args?.values || []));
          replyMethod(result);
        } else if (typeof editor?.tool === "function") {
          const vals = msg.args?.values || [];
          const result = await editor.tool(msg.action, vals.length <= 1 ? (vals[0] ?? {}) : vals);
          replyMethod(result);
        } else {
          throw new Error(`Unknown app action: ${msg.action}`);
        }
        return;
      }
      await loadRunner();
      const res = await window.__wandeskRun({
        code: String(msg.code || ""),
        args: msg.args || {},
        scope: { app: editor, wandesk: {...wandesk, fs} },
        timeout: Number(msg.timeout) || 60_000,
        callId: msg.call_id,
      });
      reply(res);
    } catch (err) {
      reply({
        ok: false,
        error: { name: String(err?.name || "Error"), message: String(err?.message || err) },
        logs: [],
        ms: 0,
      });
    }
  });

  const fileType = "application/x-wandesk-file";
  window.addEventListener("dragover", event => {
    if (launchCallbacks.length && event.dataTransfer?.types.includes(fileType)) event.preventDefault();
  });
  window.addEventListener("drop", async event => {
    const token = event.dataTransfer?.getData(fileType);
    if (!token || !launchCallbacks.length) return;
    event.preventDefault();
    const entry = await rpc("ui.dropFile",{token});
    for (const callback of launchCallbacks) callback([wrapFsItem(entry)]);
  });
  function bootI18n() {
    void applyLanguage(currentLang);
    // 兜底重扫：确保异步挂载的 SPA 界面在首帧与次帧均已完成本地化
    setTimeout(() => {
      if (activeDict && document.body) walkAndTranslate(document.body);
    }, 350);
    setTimeout(() => {
      if (activeDict && document.body) walkAndTranslate(document.body);
    }, 1200);
  }

  if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", bootI18n);
  } else {
    bootI18n();
  }

  window.addEventListener("load", () => {
    if (activeDict && document.body) walkAndTranslate(document.body);
    if (!readySent) announceReady(APP_ID);
  });
})();
