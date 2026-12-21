import { applyTheme, currentTheme } from '../ui/theme.js';
import * as P from './cloud.js';

class Session extends EventTarget {
  constructor() {
    super();
    this.user = null;
    this._pictureCache = null;
  }

  init() {
    applyTheme(currentTheme());
    void this.refresh();
  }

  async refresh() {
    this.user = await P.getUser();
    this._emit();
  }

  /** The name to show and to sign comments with. */
  get username() {
    return this.user?.username || 'WanDesk user';
  }

  get accountId() {
    return this.user?.uuid || this.user?.username || null;
  }

  /**
   * One memory-only entry for the current account, shared by home and editor.
   * Refresh on the next render after five minutes; retry missing/failed pictures
   * after one minute. No base64 in browser storage, polling, or startup wait.
   */
  async getProfilePicture() {
    const id = this._syncPictureCache();
    if (!id) return null;
    let entry = this._pictureCache;
    if (!entry || (!entry.pending && Date.now() >= entry.expires)) {
      entry = { id, picture: null, expires: 0, pending: null };
      this._pictureCache = entry;
      entry.pending = P.getProfilePicture().then((picture) => {
        entry.picture = picture;
        entry.expires = Date.now() + (picture ? 5 * 60_000 : 60_000);
        // A response from before sign-out or an account switch belongs to nobody.
        return this._pictureCache === entry ? picture : null;
      }).finally(() => { entry.pending = null; });
    }
    return entry.pending || entry.picture;
  }

  _syncPictureCache() {
    const id = this.accountId;
    if (!id || this._pictureCache?.id !== id) this._pictureCache = null;
    return id;
  }

  get theme() {
    return currentTheme();
  }

  setTheme(mode) {
    applyTheme(mode);
    this._emit();
  }

  _emit() {
    this._syncPictureCache();
    this.dispatchEvent(new CustomEvent('change'));
  }
}

export const session = new Session();
