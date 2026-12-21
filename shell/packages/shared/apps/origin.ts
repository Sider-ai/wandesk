// Desktop stays on its primary origin (wandesk.ai);
// all hosted micro-apps run on the isolated apps origin (apps.wandesk.ai) so
// host-only session cookies and window.parent are isolated by the browser.
function hostPattern(desktopOrigin: string) {
  const url = new URL(desktopOrigin);
  if (
    url.hostname === "localhost" ||
    url.hostname === "127.0.0.1" ||
    url.hostname === "[::1]"
  ) {
    return { suffix: ".localhost", shared: false };
  }
  if (url.hostname === "wandesk.ai" || url.hostname.endsWith(".wandesk.ai")) {
    return { suffix: "apps.wandesk.ai", shared: true };
  }
  return { suffix: "--" + url.hostname, shared: false };
}

export function appOrigin(desktopOrigin: string, id: string) {
  const url = new URL(desktopOrigin);
  const { suffix, shared } = hostPattern(desktopOrigin);
  url.hostname = shared ? suffix : id + suffix;
  return url.origin;
}

// On a shared host the path identifies the app. Local and preview hosts identify it by hostname.
export function hostedOriginInfo(
  desktopOrigin: string,
  url: URL,
  pathApp?: string,
) {
  const { suffix, shared } = hostPattern(desktopOrigin);
  const id = shared ? pathApp : url.hostname.slice(0, -suffix.length);
  if (
    (!shared && !/^[a-z0-9-]+$/.test(id ?? "")) ||
    url.origin !== appOrigin(desktopOrigin, id ?? "")
  )
    return null;
  return { id, shared };
}
