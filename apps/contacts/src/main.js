import { createCommands } from './commands.js'
// One exception: when another WanDesk app launches us as its contacts API (see
// src/api/), there is no UI to mount — see bootService() at the bottom.
import './styles.css'
import { hasWandesk } from './env.js'
import { store } from './store.js'
import { mountApp } from './ui/app.js'
import { readLaunchContext } from './api/protocol.js'
import { createMethods } from './api/methods.js'
import { startApiServer } from './api/server.js'
import { createSampleDataPopulator } from './demo.js'

window.contacts = { populateSampleData: createSampleDataPopulator(() =>
  !launch.serviceMode && hasWandesk ? store : null,
) }

// The browser HTTP cache can otherwise hand back stale KV responses right after
// a write (add a contact, reload, it's missing). Force no-store on Wandesk API
// calls while leaving the static SDK on the CDN cacheable.
const nativeFetch = window.fetch.bind(window)
window.fetch = function (input, init) {
  try {
    const url = typeof input === 'string' ? input : (input && input.url) || ''
    if (/\/\/([^/]*\.)?wandesk\.(com|local)/i.test(url) && !url.includes('js.wandesk.ai')) {
      init = Object.assign({}, init, { cache: 'no-store' })
    }
  } catch (_e) {
    /* fall through with the original init */
  }
  return nativeFetch(input, init)
}

const root = document.getElementById('app')

function fatal(title, message) {
  root.removeAttribute('aria-busy')
  root.innerHTML = `
    <div class="gate">
      <div class="gate__card">
        <h1 class="gate__title">${title}</h1>
        <p class="gate__lead">${message}</p>
        <button class="btn btn--primary btn--lg" onclick="location.reload()">Reload</button>
      </div>
    </div>`
}

let launch = { callerApp: '', serviceMode: false, inWandeskApp: false }

async function boot() {
  let email = ''
  try {
    const user = await window.wandesk.auth.getUser()
    email = (user && (user.email || user.username)) || ''
  } catch (_e) {
    /* non-fatal: the menu just won't show an address */
  }

  mountApp(root, { email })
  setWindowTitle('Contacts')

  // Launched by an app we serve, but with a window of our own (the caller asked
  // for the UI, not the headless service). Serve the API too, so the caller
  // isn't forced to open a second, hidden instance to talk to us.
  if (launch.callerApp) serveApi(launch.callerApp)

  try {
    await store.load()
  } catch (_e) {
    // store.error is set; render() shows a retry affordance.
  }
  const shortcuts = {
    store,
    listContacts: () => store.all || [],
    getContact: (id) => store.get(id),
    saveContact: (contact) => store.save(contact),
    saveMany: (contacts) => store.saveMany(contacts),
    deleteContact: (id) => (typeof store.remove === 'function' ? store.remove(id) : null),
  }
  window.wandesk?.app?.expose?.(Object.assign(shortcuts, createCommands(shortcuts)))
}

/* ---- App-to-app API ------------------------------------------------------ */

// How long a headless service instance stays alive with nothing to do. The
// client re-launches us on demand, and closing the window frees the connection
// on both sides, so a short-lived service is the tidy default.
const SERVICE_IDLE_MS = 5 * 60 * 1000

function setWindowTitle(title) {
  try {
    if (window.wandesk.ui && typeof window.wandesk.ui.setWindowTitle === 'function') {
      window.wandesk.ui.setWindowTitle(title)
    }
  } catch (_e) {
    /* ignore — only meaningful inside the Wandesk desktop */
  }
}

/** Hand the API to the app that launched us. Returns the server, or null when
 *  that app has no grant (see api/protocol.js). */
function serveApi(callerApp, { onActivity } = {}) {
  let connection = null
  try {
    connection = window.wandesk.ui.parentApp()
  } catch (_e) {
    return null
  }
  if (!connection) return null
  return startApiServer({
    connection,
    callerApp,
    methods: createMethods({ store }),
    subscribe: (fn) => store.subscribe(fn),
    // So a `changed` notice means the address book changed, and not that the
    // store emitted — which it also does for a re-read and for UI state.
    revision: () => store.revision(),
    onActivity,
  })
}

/**
 * Headless boot: another app launched us purely to use the contacts API, so
 * there is no UI to mount and no window to show. index.html has already hidden
 * the window (before this bundle loaded, to avoid a flash); we hide again here
 * because that early attempt is best-effort.
 *
 * The panel rendered below is a safety net — it is what the user would see if
 * hiding failed, or if they un-hide the window from the taskbar.
 */
function bootService() {
  hideWindow()
  setWindowTitle('Contacts')

  let idleTimer = null
  let server = null
  const touch = () => {
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = setTimeout(() => {
      if (server) server.stop()
      exit()
    }, SERVICE_IDLE_MS)
  }
  server = serveApi(launch.callerApp, { onActivity: touch })

  if (!server) {
    // Not an app we serve. Don't linger as an invisible process: close the
    // window if we can, and otherwise show it with an explanation rather than
    // leaving a hidden instance the user can't see.
    console.warn(
      `[contacts] "${launch.callerApp || 'an unidentified app'}" is not allowed to use the contacts API`,
    )
    renderServicePanel(launch.callerApp, false)
    if (!exit()) showWindow()
    return
  }

  renderServicePanel(launch.callerApp, true)
  touch()
}

function renderServicePanel(callerApp, allowed) {
  root.removeAttribute('aria-busy')
  root.innerHTML = `
    <div class="gate">
      <div class="gate__card">
        <img class="gate__mark" src="./icon.svg" width="76" height="76" alt="" />
        <h1 class="gate__title">Contacts</h1>
        <p class="gate__lead" data-service-lead></p>
      </div>
    </div>`
  // The caller's name comes from the launch URL, so it goes in as text, never
  // as markup.
  const app = callerApp ? callerApp[0].toUpperCase() + callerApp.slice(1) : 'Another app'
  root.querySelector('[data-service-lead]').textContent = allowed
    ? `${app} is using your contacts. Nothing leaves your Wandesk account, and you can close this window at any time.`
    : `${app} asked to use your contacts and was not allowed to. You can close this window.`
}

function hideWindow() {
  try {
    window.wandesk.ui.hideWindow()
  } catch (_e) {
    /* best-effort: an older desktop may not support it */
  }
}

function showWindow() {
  try {
    window.wandesk.ui.showWindow()
  } catch (_e) {
    /* best-effort */
  }
}

/** Close this instance. Returns false when the SDK can't (nothing happened). */
function exit() {
  try {
    if (typeof window.wandesk.exit !== 'function') return false
    window.wandesk.exit(0)
    return true
  } catch (_e) {
    return false
  }
}

function init() {
  if (!hasWandesk) {
    fatal('Connection problem', 'Could not reach WanDesk. Check your connection and reload.')
    return
  }
  launch = readLaunchContext(window)
  if (launch.serviceMode) {
    bootService()
    return
  }
  boot()
}

init()
