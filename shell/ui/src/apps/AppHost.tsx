import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { DesktopMessages, Language } from '../lib/i18n';
import type { DesktopMe, FsEntry, OpenWindow } from '../lib/types';
import type { DesktopConnection } from '../os/DesktopConnection';
import type { WallpaperId } from '../os/wallpapers';
import AppIcon from '../kit/AppIcon';
import type { DesktopAppMeta } from './catalog';
import type { SettingsLocation } from './settings/pages';

const entries=import.meta.glob<{NativeApp:React.ComponentType<AppHostProps>}>('./*/index.tsx')
const nativeApps=new Map(Object.entries(import.meta.glob<{default:DesktopAppMeta}>('./*/meta.ts',{eager:true})).map(([path,{default:meta}])=>{
  const load=entries[path.replace('meta.ts','index.tsx')]
  if(!load || path!=='./'+meta.id+'/meta.ts') throw new Error('Invalid native app '+meta.id)
  return [meta.id,lazy(async()=>({default:(await load()).NativeApp}))]
}))

export type ThemeMode = 'light' | 'dark' | 'system';

export interface AppHostContext {
  lang: Language;
  setLang: (lang: Language) => void;
  m: DesktopMessages;
  me: DesktopMe | null;
  theme: ThemeMode;
  setTheme: (next: ThemeMode) => void;
  isDark: boolean;
  wallpaper: WallpaperId;
  setWallpaper: (id: WallpaperId) => void;
  installedApps: string[];
  onInstalledChange: (next: string[]) => void;
  openAssistant: (target: { prompt?: string; session?: string }) => void;
  onOpenFile: (entry: FsEntry) => void;
  onOpenApp: (appId: string, filePath?: string, opts?: { background?: boolean; reload?: boolean }) => void;
  connection: DesktopConnection;
  onAppsChanged?: () => void;
  onFileWritten?: (path: string) => void;
  settingsLocation: SettingsLocation;
  setSettingsLocation: (next: SettingsLocation) => void;
  hiddenApps: ReadonlySet<string>;
  onShowIcon: (id:string, visible:boolean) => void;
  initialOrder: { id: string; cancelled: boolean } | null;
  onClearInitialOrder: () => void;
  onResetLayout: () => Promise<void>;
  onHostAction: (action: 'reload' | 'logout' | 'navigate', url?: string) => void;
  appUrlFor: (win: OpenWindow, meta: DesktopAppMeta) => string;
  windowTitle: (win: OpenWindow, meta: DesktopAppMeta) => string;
  registerIframe: (winId: string, el: HTMLIFrameElement | null) => void;
}

export interface AppHostProps {
  app: DesktopAppMeta;
  win: OpenWindow;
  ctx: AppHostContext;
}

/** 统一应用运行时宿主：按 AppManifest.runtime 分发 native 预置应用或 iframe 托管微应用 */
export function AppHost({ app, win, ctx }: AppHostProps) {
  if (app.runtime === 'native') {
    const View = nativeApps.get(app.id)
    if(!View) throw new Error('Missing native app '+app.id)
    return <Suspense fallback={null}><View app={app} win={win} ctx={ctx}/></Suspense>
  }

  return <IframeAppView app={app} win={win} ctx={ctx} />;
}

function IframeAppView({ app, win, ctx }: AppHostProps) {
  // 仅在窗口/文件/应用版本变化时固化初始 URL；语言切换通过 postMessage 同步，避免重载丢失未保存内容
  const initialUrlRef = useRef<{ key: string; url: string } | null>(null);
  const urlKey = `${win.id}:${app.id}:${win.filePath || ''}`;
  if (!initialUrlRef.current || initialUrlRef.current.key !== urlKey) {
    initialUrlRef.current = { key: urlKey, url: ctx.appUrlFor(win, app) };
  }
  const src = initialUrlRef.current.url;
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setLoaded(false);

  }, [src]);

  return (
    <div className="win-frame-wrap">
      {!loaded && (
        <div className="win-loading" aria-hidden="true">
          <AppIcon id={app.id} size={52} />
          <div className="win-loading-bar">
            <i />
          </div>
        </div>
      )}
      <iframe
        ref={(el) => ctx.registerIframe(win.id, el)}
        className={`win-frame ${loaded ? 'ready' : ''}`}
        src={src}
        title={ctx.windowTitle(win, app)}
        sandbox={app.runtime === 'miniapp' ? 'allow-scripts allow-forms allow-downloads allow-modals' : 'allow-same-origin allow-scripts allow-forms allow-downloads allow-modals allow-presentation'}
        allow={
          app.runtime === 'miniapp'
            ? 'clipboard-read; clipboard-write; autoplay; fullscreen'
            : 'clipboard-read; clipboard-write; microphone; camera; display-capture; geolocation; midi; autoplay; fullscreen; screen-wake-lock'
        }
        onLoad={() => setLoaded(true)}
      />
    </div>
  );
}
