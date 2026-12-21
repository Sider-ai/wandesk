// Entry point: mounts the app component. The shell only provides an iframe —
// mounting is the app's own job.
import { createRoot } from "react-dom/client";
import "./wandesk/base.css";
import App from "./index";
const root = createRoot(document.getElementById("root")!);
const i18n = (window as any).wandesk?.i18n;
const render = (lang: string) => root.render(<App appId="weather" lang={lang} />);
render(i18n?.getLang() ?? 'en');
i18n?.onLangChange(render);
