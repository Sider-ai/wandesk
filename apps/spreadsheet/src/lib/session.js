
import { applyTheme } from '../ui/theme.js';
import { setLocale } from '../core/format.js';
import * as P from './cloud.js';
import { t } from '../i18n/index.js';
import { setStorageUser, setGuestStorage } from './account-storage.js';

class Session extends EventTarget {
  constructor() {
    super();
    this.settings = { theme: 'system' };
    this.user = null;
    this._localChanges = {}; // preferences chosen without the account's record at hand (no session, or a store unreachable at boot), to lay over it
    this._settingsLoaded = false; // has the account's record been read? Until then the settings are this browser's copy of it (see _adoptAccountSettings)
  }

  async init() {
    await this.refresh();
  }

  async refresh() {
    const [stored, user] = await Promise.all([P.loadSettings(), P.getUser()]);
    this.user = user;
    if (user) setStorageUser(user);
    else setGuestStorage();
    this._adoptAccountSettings(stored);
    this._emit();
  }

  _adoptSettings(settings) {
    const before = this.settings.locale || 'en-US';
    this.settings = settings;
    applyTheme(settings.theme || 'system');
    setLocale(settings.locale || 'en-US');
    // A regional format that arrives mid-session (the account's record, read late) redraws the sheet as a chosen one does.
    if ((settings.locale || 'en-US') !== before && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('app:locale', { detail: { locale: settings.locale || 'en-US' } }));
  }

  /**
   * The account's record, as read: the truth, and this browser keeps a copy of it for a boot that
   * cannot reach the store. Not readable (offline, a flaky connection), the copy last read stands in,
   * so the theme and regional format stay what they were, and nothing derived from it is written back:
   * a record of the defaults would erase the preferences the account keeps. Choices made before the
   * record was at hand are laid over it and, once it is, persisted with it.
   */
  _adoptAccountSettings(stored) {
    this._settingsLoaded = !!stored;
    if (stored) P.saveLocalSettings(stored);
    this._adoptSettings({ ...(stored ?? P.loadLocalSettings()), ...this._localChanges });
    if (stored && Object.keys(this._localChanges).length) {
      const carried = this._localChanges;
      this._localChanges = {};
      this._persist(carried);
    }
  }

  /** Signed in, but the record was not readable at boot: ask again, once at a time, and adopt it when it is. */
  _readAccountSettings() {
    this._settingsRead ??= P.loadSettings().then((stored) => {
      if (stored && !this._settingsLoaded) { this._adoptAccountSettings(stored); this._emit(); }
      return this._settingsWrite;
    }).finally(() => { this._settingsRead = null; });
    return this._settingsRead;
  }

  /** Regional format: how numbers and dates are shown and read (en-US, de-DE, ...). */
  async setLocale(code) {
    setLocale(code);
    window.dispatchEvent(new CustomEvent('app:locale', { detail: { locale: code } }));
    await this.update({ locale: code });
  }

  /** The name to show. */
  get username() {
    return this.user?.username || t('session.wandeskUser');
  }

  async update(patch) {
    // Merge immediately so a second preference change sees the first one.
    const next = this.settings = { ...this.settings, ...patch };
    this._emit();
    if (!this._settingsLoaded) {
      // No account record to lay the choice over yet (no session, or the store could not be reached at
      // boot): this browser keeps it, and it moves into the account once the record is read.
      this._localChanges = { ...this._localChanges, ...patch };
      P.saveLocalSettings(next);
      await this._readAccountSettings();
      return;
    }
    await this._persist(patch);
  }

  /** Serialize writes so a slower request cannot persist an older choice last; this browser's copy follows each. */
  _persist(patch) {
    const next = { ...this.settings, ...patch };
    this._settingsWrite = (this._settingsWrite || Promise.resolve()).catch(() => {}).then(() => P.saveSettings({}, next)).then(() => P.saveLocalSettings(next));
    return this._settingsWrite;
  }

  async setTheme(mode) {
    applyTheme(mode);
    await this.update({ theme: mode });
  }

  _emit() {
    this.dispatchEvent(new CustomEvent('change'));
  }
}

export const session = new Session();
