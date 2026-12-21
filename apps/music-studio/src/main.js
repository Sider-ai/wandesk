import { studioCommands } from './commands.js';
import './styles/tokens.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/panels.css';
import { App } from './app.js';
import { FEATURES } from './features.js';
import { showAlphaNotice } from './ui/alpha.js';

const app = new App(document.getElementById('app'));
if (import.meta.env.DEV) window.ms = app;
try {
  app.start(FEATURES);
  app.emit('ready');
  window.wandesk?.app?.expose?.({
    app,
    ...studioCommands(app),
  });
} catch (err) {
  console.error(err);
  document.getElementById('app').textContent = 'Music Studio could not start. Reload the page to try again.';
}
