import { useEffect, useRef } from "react";
import { t } from "../lib/i18n";
import { publish, subscribe } from "./bus";
import { WebSurface, webAvailable } from "./web";

// One iframe and one message channel. Hosted apps share the Space origin;
// the installed desktop still uses a local origin for each app.
type Props = {
  appId: string;
  url: string | null;
  hosted: boolean;
  mount?: "window" | "panel";
  /** The shell hands its own actions back: an app requesting to open another app, change its title, close itself. */
  onOpenApp?: (appId: string, route: string) => void;
  onCompose?: (text: string) => void;
  onTitle?: (title: string) => void;
  onClose?: () => void;
  onToast?: (text: string, kind: string) => void;
};

export function AppFrame({ appId, url, hosted, mount = "window", onOpenApp, onCompose, onTitle, onClose, onToast }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const surface = useRef<WebSurface | null>(null);
  // The shell hands these in fresh on every render; keeping them in a ref is what lets the bridge below
  // be set up once per app instead of being torn down — and the app's pages destroyed — on every repaint.
  const handlers = useRef({ onOpenApp, onCompose, onTitle, onClose, onToast });
  handlers.current = { onOpenApp, onCompose, onTitle, onClose, onToast };

  // ── postMessage bridge: the app frontend's window.wandesk.* lands here ──
  useEffect(() => {
    if (!url) return;
    const origin = new URL(url).origin;
    const post = (msg: unknown) => frame.current?.contentWindow?.postMessage(msg, origin);

    // Events from other instances of the same app, forwarded into this iframe
    const listener = (event: string, payload: unknown) => post({ __wandesk: true, event, payload });
    const unsubscribe = subscribe(appId, listener);

    // A real browser page, when the app asks for one: the shell owns where it may paint (see web.ts)
    const web = () => (surface.current ||= new WebSurface(() => frame.current, (event) => post({ __wandesk: true, event: "web", payload: event })));

    const onMessage = (e: MessageEvent) => {
      const msg = e.data;
      if (!msg || msg.__wandesk !== true || !msg.method) return;
      if (e.origin !== origin || e.source !== frame.current?.contentWindow) return; // only accept messages from this exact iframe
      const reply = (result: unknown, err?: string) =>
        post({ __wandesk: true, id: msg.id, result, error: err });
      const p = msg.params || {};
      try {
        switch (msg.method) {
          case "context": reply({ appId, mount }); break;
          case "toast": handlers.current.onToast?.(String(p.text || ""), String(p.kind || "info")); reply({ ok: true }); break;
          case "confirm": reply({ ok: window.confirm(String(p.text || "")) }); break;
          case "title": handlers.current.onTitle?.(String(p.text || "")); reply({ ok: true }); break;
          case "openApp": handlers.current.onOpenApp?.(String(p.appId || ""), String(p.route || "/")); reply({ ok: true }); break;
          case "openExternal": window.open(String(p.url || ""), "_blank", "noopener"); reply({ ok: true }); break;
          case "compose": handlers.current.onCompose?.(String(p.text || "")); reply({ ok: true }); break;
          case "copyText": void navigator.clipboard?.writeText(String(p.text || "")); reply({ ok: true }); break;
          case "close": handlers.current.onClose?.(); reply({ ok: true }); break;
          case "emit": publish(appId, String(p.event || ""), p.payload, listener); reply({ ok: true }); break;
          case "web.available": reply({ available: webAvailable() }); break;
          case "web.create": web().create(String(p.url || "about:blank")).then(reply, (e) => reply(null, String(e?.message || e))); break;
          case "web.destroy": web().destroy(Number(p.id)).then(reply, (e) => reply(null, String(e?.message || e))); break;
          case "web.place": reply(web().place(Number(p.id), p.rect ?? null)); break;
          case "web.call": web().call(Number(p.id), String(p.method || ""), p.args || []).then(reply, (e) => reply(null, String(e?.message || e))); break;
          default: reply(null, `Unknown method: ${msg.method}`); // an internal protocol error, not user-facing copy
        }
      } catch (err: any) {
        reply(null, String(err?.message || err));
      }
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      unsubscribe();
      surface.current?.dispose();
      surface.current = null;
    };
  }, [appId, mount, url]);

  if (!url) return <div className="appframe-msg">{t("appframe.notReady")}</div>;

  return (
    <iframe
      ref={frame}
      className="appframe"
      src={url}
      sandbox={hosted ? undefined : "allow-scripts allow-same-origin allow-forms allow-popups allow-modals"}
      title={appId}
    />
  );
}
