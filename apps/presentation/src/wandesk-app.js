import { createPresentationCommands } from "./commands.js";
import {
  P,
  THEMES,
  groupParents,
  slideTitle,
  slideDescription,
  shapeLabel,
  hasTextBody,
  displayShapeText,
} from "./model.js";
import { runTool } from "./app-tools.js";

const trim = (t, n = 80) => {
  const s = String(t ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};
const inches = (emu) => Math.round((emu / 914400) * 100) / 100;

function deckSnapshot(
  pres,
  { slideIndex = 0, selectionIds = [], theme = "studio", docName = "", now = new Date() } = {},
) {
  const lines = [];
  const day = now.toLocaleDateString("en-CA");
  lines.push(
    `Today is ${day} (${now.toLocaleDateString("en-US", { weekday: "long" })}).${docName ? ` The file is "${docName}".` : ""}`,
  );
  const size = P.getSlideSize(pres) || { width: 12192000, height: 6858000 };
  const all = P.getSlides(pres);
  const t = THEMES[theme] || THEMES.studio;
  lines.push(
    `${all.length} slide${all.length === 1 ? "" : "s"}, ${inches(size.width)} × ${inches(size.height)} in. Palette "${theme}": background ${t.bg}, text ${t.ink}, accent ${t.accent}, muted ${t.muted}, panel ${t.panel}.`,
  );
  const outline = all.slice(0, 40).map((s, i) => {
    const title = slideTitle(s, pres) || slideDescription(s, pres).split("\n")[0] || "";
    return `${i + 1}. ${title ? trim(title, 70) : "(no text)"}${P.isSlideHidden(s) ? " [hidden]" : ""}`;
  });
  if (all.length > 40) outline.push(`… ${all.length - 40} more`);
  lines.push(`Slides:\n${outline.join("\n")}`);
  const current = all[slideIndex];
  if (current) {
    const shapes = P.getSlideShapes(current);
    const parents = groupParents(current);
    const selected = new Set(selectionIds);
    lines.push(
      `The user is on slide ${slideIndex + 1}, which has ${shapes.length} object${shapes.length === 1 ? "" : "s"}${shapes.length ? ":" : "."}`,
    );
    for (const s of shapes.slice(0, 30)) {
      const id = P.getShapeId(s);
      const label =
        hasTextBody(s) && displayShapeText(pres, s)
          ? `text "${trim(displayShapeText(pres, s), 90)}"`
          : trim(shapeLabel(s, pres), 60);
      lines.push(
        `- id ${id}${parents.has(id) ? ` (in group ${P.getShapeId(parents.get(id))})` : ""}: ${label}${selected.has(id) ? " [selected]" : ""}`,
      );
    }
    if (shapes.length > 30) lines.push(`… ${shapes.length - 30} more`);
    if (selected.size)
      lines.push(`Selected: ${[...selected].map((id) => `id ${id}`).join(", ")} on slide ${slideIndex + 1}.`);
    else lines.push("Nothing is selected.");
  }
  return lines.join("\n");
}

export function registerWandeskApp(env) {
  const overview = () => ({
    ...(typeof env.docMeta === "function" ? env.docMeta() : {}),
    ...env.historyState(),
    slideCount: P.getSlides(env.pres()).length,
    slideIndex: env.slideIndex(),
    theme: env.theme(),
    snapshot: deckSnapshot(env.pres(), {
      slideIndex: env.slideIndex(),
      selectionIds: env.selectionIds(),
      docName: typeof env.docMeta === "function" ? env.docMeta().name : "",
    }),
  });

  // 暴露幻灯片文稿核心对象与原生 23 个工具给 desktop_app_run
  window.wandesk?.app?.expose?.((fs) => {
    const saveToCloud = async (nameOrPath) => {
      if (typeof env.saveToCloud !== "function") throw new Error("Cloud save is unavailable.");
      return env.saveToCloud(nameOrPath, fs);
    };
    const api = {
      env,
      get pres() {
        return env.pres();
      },
      get slides() {
        return P.getSlides(env.pres());
      },
      P,
      THEMES,
      overview,
      saveToCloud,
      save: saveToCloud,
      async tool(name, args = {}) {
        if (name === "get_overview") return overview();
        if (name === "save_cloud") return saveToCloud(args?.path || args?.name);
        const res = await runTool(name, args, env);
        return {
          ok: res?.ok !== false,
          changed: Boolean(res?.changed),
          content: typeof res?.content === "string" ? res.content : String(res?.content ?? ""),
        };
      },
    };
    const { commands, exec } = createPresentationCommands({
      ...env, fs, overview, saveToCloud, tool: api.tool,
    });
    return Object.assign(api, {
      commands,
      exec,
      undo: (steps) => exec("edit.undo", { steps }),
      redo: (steps) => exec("edit.redo", { steps }),
      addChart: (args) => exec("insert.chart", args),
      addImage: (args, options) => exec("insert.image",
        typeof args === "string" ? { ...options, path: args } : args),
    });
  });
}
