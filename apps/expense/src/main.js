import { createAppApi } from './commands.js';
import './styles/index.css';
import { el } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { store } from './lib/store.js';
import { applyTheme } from './ui/theme.js';
import { mountShell } from './ui/shell.js';
import { shouldOnboard, openOnboarding } from './ui/onboarding.js';
import { openCapture } from './ui/capture.js';

const appRoot = document.getElementById('app');

function showError(title, message, onRetry) {
  appRoot.replaceChildren(el('div.auth-view', {},
    el('div.auth-card', {},
      el('div.empty-icon', { html: icon('wifiOff', 28) }),
      el('h1.auth-title', { style: { fontSize: '22px' } }, title),
      el('p.auth-sub', {}, message),
      el('button.btn.btn-primary.auth-cta', { type: 'button', onclick: onRetry }, 'Try again'))
  ));
}

async function start() {
  if (typeof wandesk === 'undefined') {
    showError('Couldn’t reach Wandesk', 'The Wandesk SDK failed to load. Check your connection and try again.', () => location.reload());
    return;
  }
  await boot();
}

async function boot() {
  try {
    await store.init();
  } catch (err) {
    console.error(err);
    showError('Couldn’t load your data', navigator.onLine ? 'Something went wrong talking to your Wandesk cloud.' : 'You appear to be offline.', () => location.reload());
    return;
  }
  // Settings win over the pre-paint localStorage value (they sync across devices).
  applyTheme(store.settings.theme || 'system');
  mountShell(appRoot);
  if (shouldOnboard(store)) openOnboarding({ onCapture: () => openCapture() });
  setupOfflineBanner();

  window.wandesk?.app?.expose?.(createAppApi(store));
}

function setupOfflineBanner() {
  let banner = null;
  const update = () => {
    if (!navigator.onLine && !banner) {
      banner = el('div.offline-banner', { html: icon('wifiOff', 15, 2) }, ' You’re offline. Changes can’t be saved until you reconnect');
      document.body.append(banner);
    } else if (navigator.onLine && banner) {
      banner.remove();
      banner = null;
    }
  };
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  update();
}

if (import.meta.env?.DEV) window.__exp = { store };

start();
