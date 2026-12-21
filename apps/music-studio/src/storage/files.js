// File operations behind the File menu: open, save, save as, download,
// import audio and MIDI, recent files, and app.importAudio. The rules:
//
// Projects live in Projects/. Each new sample uploads with the first save that needs it.
//
// Save state is shown through app.file ({ path, name }),
// app.saving (+ app 'saving' event) and store.markSaved().

import * as wandesk from './cloud.js';
import { MAX_IMPORT_BYTES, SampleExistsError, SampleRecoveryError } from './library.js';
import * as E from '../model/edits.js';
import { createChannel, colorAt, freeInsert, FILE_EXT } from '../model/project.js';
import { decodeAudio } from '../audio/samples.js';
import { defaultParams } from '../instruments/catalog.js';
import { readMidi, isMidi, writeMidi } from '../io/midi.js';
import { importMidi, projectToMidi } from '../io/midi-project.js';
import { downloadBlob, chooseFiles, safeFileName, stripExtension } from '../io/download.js';
import { AUDIO_EXTENSIONS, isAudioName } from '../io/wav.js';
import { reserveId } from '../lib/util.js';
import { h } from '../lib/dom.js';
import { openDialog, confirmDialog, promptDialog } from '../ui/dialog.js';

const RECENT_MAX = 10;
// Projects with embedded samples can be large, but not this large.
const MAX_PROJECT_BYTES = 512 * 1024 * 1024;
const PROJECT_ACCEPT = `${FILE_EXT},.mid,.midi,application/json,audio/midi`;
const AUDIO_ACCEPT = `audio/*,${AUDIO_EXTENSIONS.join(',')}`;

const mb = (n) => `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;

export function baseName(path = '') {
  return path.slice(path.lastIndexOf('/') + 1);
}

// Missing media may still be restored by undo or an active gesture. Reuse
// shared model collections while collecting their IDs and local aliases.
function sampleIdsInHistory(store, cache) {
  const used = new Set(cache.ids?.() || []), samples = new Set(), channels = new Set();
  const projects = [store.project, store.gesture?.start, ...store.undoStack.map((e) => e.project), ...store.redoStack.map((e) => e.project)];
  for (const p of projects) {
    if (!p) continue;
    if (!samples.has(p.samples)) {
      samples.add(p.samples);
      for (const [id, ref] of Object.entries(p.samples)) {
        used.add(id);
        if (ref.id) used.add(ref.id);
        if (ref.local) used.add(ref.local);
      }
    }
    if (!channels.has(p.channels)) {
      channels.add(p.channels);
      for (const ch of p.channels) if (ch.sample) used.add(ch.sample);
    }
  }
  return used;
}

export class ProjectFiles {
  constructor(app, lib) {
    this.app = app;
    this.lib = lib;
    this.store = app.store;
    // Counts project replacements (open, new, restore): a save that finishes
    // after one must not point the app at the file it was writing.
    this.loads = 0;
    this.openRequest = 0;
    this.store.on('change', (_p, _prev, info) => {
      if (info?.source === 'load') {
        this.loads++;
        this.lib.pruneTemporarySamples?.(_p);
      }
    });
  }

  /** Resolves once no save is running. */
  whenIdle() {
    if (!this.app.saving) return Promise.resolve();
    return new Promise((resolve) => {
      const off = this.app.on('saving', () => {
        if (this.app.saving) return;
        off();
        resolve();
      });
    });
  }

  /** What a save writes: the gesture's start state while a drag is in progress. */
  snapshot() {
    return this.store.gesture ? this.store.gesture.start : this.store.project;
  }

  hasDrive() {
    return wandesk.sdk()?.fs;
  }

  setFile(file) {
    this.app.file = file?.path ? { projectName: this.store.project.name, ...file } : file;
    this.app.emit('file');
  }

  setSaving(on) {
    this.app.saving = on;
    this.app.emit('saving');
  }

  /** Asks before replacing a project with unsaved changes (same wording as New). */
  async confirmDiscard() {
    if (!this.store.dirty && !this.lib.hasTemporarySamples?.(this.store.project)) return true;
    return this.save();
  }

  /** Replaces the open project and loads its samples in the background. */
  loadProject(project, file, { dirty = false, quietSamples = false } = {}) {
    this.app.engine.stop();
    const previous = this.store.project.samples || {};
    for (const id of this.app.samples.ids()) {
      const before = previous[id], after = project.samples?.[id];
      if (!before || !after || (before.local || id) !== (after.local || id) || (before.path || null) !== (after.path || null)) this.app.samples.delete(id);
    }
    this.store.load(project);
    if (dirty) this.store.dirty = true;
    this.setFile(file);
    if (file && (file.path || file.local)) this.addRecent(file);
    this.app.emit('saving');
    return this.loadSamples(project, { quiet: quietSamples });
  }

  async loadSamples(project, { quiet = false } = {}) {
    if (!Object.keys(project.samples || {}).length) return { loaded: 0, missing: [] };
    const loads = this.loads;
    const isCurrent = () => this.loads === loads;
    const r = await this.lib.loadSamples(project, this.app.samples, { isCurrent });
    if (r.missing.length && !quiet && isCurrent()) {
      const list = r.missing.slice(0, 3).join(', ') + (r.missing.length > 3 ? ` and ${r.missing.length - 3} more` : '');
      this.app.notify(`${r.missing.length === 1 ? 'A sample was' : `${r.missing.length} samples were`} not found (${list}). Their channels are kept.`, { error: true, timeout: 9000 });
    }
    if (!quiet && isCurrent() && this.lib.hasTemporarySamples?.(this.store.project)) this.temporarySampleNotice();
    return r;
  }

  temporarySampleNotice() {
    this.app.notify('Some audio could not be saved in this browser and is kept only for this session. Use File > Save to your device or save to Wandesk before closing.', { error: true, timeout: 12000 });
  }

  // ---------------------------------------------------------------- open

  #openAttempt() {
    const request = ++this.openRequest;
    const loads = this.loads;
    return { approved: null, current: () => this.openRequest === request && this.loads === loads };
  }

  async #approveOpen(attempt) {
    if (!attempt.current()) return false;
    const before = this.store.project;
    if (before !== attempt.approved && !(await this.confirmDiscard())) return false;
    if (!attempt.current() || this.store.project !== before) return false;
    attempt.approved = before;
    return true;
  }

  async #finishOpen(attempt, project, file, { dirty = false } = {}) {
    if (!(await this.#approveOpen(attempt)) || !attempt.current() || this.store.project !== attempt.approved) return false;
    this.loadProject(project, file, { dirty });
    this.app.notify(`Opened ${project.name}${dirty ? '. Save to keep it in Music Studio.' : ''}`);
    return true;
  }

  async open() {
    return this.openFromWandesk();
  }

  async openFromWandesk() {
    let dir;
    try {
      dir = await this.lib.cloudProjectsDir();
    } catch {
      dir = undefined;
    }
    const items = await wandesk.pickFiles({ multiple: false, accept: FILE_EXT, path: dir });
    const item = items[0];
    if (!item) return;
    if (/\.midi?$/i.test(item.name || '')) return this.importMidiBlob(item.read(), item.name);
    return this.openPath(item.path);
  }

  async openPath(path) {
    wandesk.requireSignedIn();
    const attempt = this.#openAttempt();
    if (!(await this.#approveOpen(attempt)) || !attempt.current()) return false;
    let project;
    try {
      project = await this.lib.loadCloud(path);
    } catch (err) {
      throw new Error(wandesk.errorMessage(err, 'The project could not be opened.'));
    }
    const name = stripExtension(baseName(path));
    return this.#finishOpen(attempt, project, { path, name });
  }


  /** File > Open from this device: a .msproj (or a .mid, imported into the current project). */
  async openDeviceFile() {
    const [file] = await chooseFiles({ accept: PROJECT_ACCEPT });
    if (file) return this.openFile(file);
    return false;
  }

  /** Opens or imports a File the user chose or dropped. */
  async openFile(file) {
    const name = file.name || '';
    if (/\.midi?$/i.test(name)) return this.importMidiBlob(file, name);
    if (isAudioName(name) || file.type?.startsWith('audio/')) return this.app.importAudio(file, { name });
    const attempt = this.#openAttempt();
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    if (!attempt.current()) return false;
    if (isMidi(head)) return this.importMidiBlob(file, name);
    if (file.size > MAX_PROJECT_BYTES) throw new Error(`"${name}" is ${mb(file.size)}, too large for a Music Studio project.`);
    const project = await this.lib.readProjectText(await file.text());
    return this.#finishOpen(attempt, project, null, { dirty: true });
  }

  // ---------------------------------------------------------------- save

  /** File > Save. `auto` is the cloud autosave: never prompts, cloud files only. */
  async save() {
    while (this.app.saving) await this.whenIdle();
    if (!this.store.dirty && !this.lib.hasTemporarySamples(this.store.project)) return true;
    const file = this.app.file;
    return this.saveCloudTo(file?.path, { auto: true, fresh: !file?.path });
  }

  /** File > Save as: asks for a name and saves a new copy. */
  async saveAs() {
    const loads = this.loads;
    if (!this.hasDrive()) return false;
    const name = await promptDialog({
      title: 'Save project as',
      label: 'Name (saved to your Wandesk cloud)',
      value: this.app.file?.name || this.store.project.name,
      confirm: 'Save',
      validate: (v) => (v.trim() ? '' : 'Enter a name.'),
    });
    if (name === null || this.loads !== loads) return false;
    // An autosave may have started while the dialog was open.
    await this.whenIdle();
    if (this.loads !== loads) return false;
    const clean = name.trim().slice(0, 120);
    const path = await this.lib.cloudPathFor(clean);
    while (this.app.saving) await this.whenIdle();
    if (this.loads !== loads) return false;
    this.renameProject(clean);
    return this.saveCloudTo(path, { fresh: true });
  }

  renameProject(name) {
    if (this.store.project.name !== name) this.store.apply('Rename project', (p) => E.setProjectProps(p, { name }));
  }

  async saveCloudTo(path, { auto = false, fresh = false } = {}) {
    this.app.saveFailed = false;
    this.setSaving(true);
    const snapshot = this.snapshot();
    const loads = this.loads;
    try {
      if (!path) path = await this.lib.cloudPathFor(snapshot.name);
      else if (auto && this.app.file?.projectName && this.app.file.projectName !== snapshot.name) {
        const moved = await wandesk.sdk().fs.rename(path, safeFileName(snapshot.name) + FILE_EXT);
        path = moved.path;
        this.setFile({ path, name: stripExtension(moved.name), projectName: snapshot.name });
      }
      const r = await this.lib.saveCloud(snapshot, this.store.view, { path, fresh });
      const name = stripExtension(baseName(r.path));
      this.addRecent({ path: r.path, name });
      // Another project was opened meanwhile: it keeps its own file and state.
      if (this.loads !== loads) return true;
      // Edits made while saving stay unsaved.
      if (this.store.project === snapshot) this.store.markSaved();
      this.setFile({ path: r.path, name, projectName: snapshot.name });
      if (r.missing.length) this.app.notify(`Saved, but ${r.missing.length === 1 ? 'one sample is' : `${r.missing.length} samples are`} not on this device and could not be uploaded.`, { error: true });
      return true;
    } catch (err) {
      this.app.saveFailed = true;
      if (auto) {
        this.app.notify('Save failed', { error: true });
        if (wandesk.isQuotaError(err)) this.app.notify(wandesk.errorMessage(err), { error: true });
        return false;
      }
      this.app.notify(wandesk.errorMessage(err, 'The project could not be saved.'), { error: true, action: { label: 'Save to device', run: () => this.download() } });
      return false;
    } finally {
      this.setSaving(false);
    }
  }


  /** File > Save to your device: downloads a self-contained .msproj. */
  async download({ project = this.store.project, view = { ...this.store.view }, name = this.app.file?.name || project.name } = {}) {
    const filename = `${safeFileName(name)}${FILE_EXT}`;
    const { blob, missing, skipped } = await this.lib.exportFile(project, view);
    downloadBlob(blob, filename);
    if (skipped) this.app.notify('Downloaded. Some samples were too large to include in the file.', { error: true });
    else if (missing.length) this.app.notify(`Downloaded without ${missing.length === 1 ? 'one missing sample' : `${missing.length} missing samples`}.`, { error: true });
    else this.app.notify('Project file downloaded');
  }

  // ---------------------------------------------------------------- recent

  addRecent(file) {
    const entry = { path: file.path, name: file.name };
    const list = (this.app.prefs.get('recent') || []).filter((r) => r.path !== entry.path);
    this.app.prefs.set('recent', [{ ...entry, at: Date.now() }, ...list].slice(0, RECENT_MAX));
  }

  recentMenuItems() {
    const list = (this.app.prefs.get('recent') || []).filter((r) => r.path);
    const hasDrive = this.hasDrive();
    const items = list.map((r) => ({
      type: 'cmd',
      label: r.name || baseName(r.path || '') || 'Project',
      icon: r.path ? 'cloud' : 'hard-drive',
      keys: r.path && !hasDrive ? 'Unavailable' : '',
      enabled: !r.path || hasDrive,
      run: () => this.openRecent(r),
    }));
    if (items.length) items.push({ type: 'sep' }, { type: 'cmd', label: 'Clear recent projects', run: () => this.app.prefs.set('recent', []) });
    return items;
  }

  async openRecent(r) {
    try {
      await this.openPath(r.path);
    } catch (err) {
      this.app.prefs.set('recent', (this.app.prefs.get('recent') || []).filter((x) => x !== r && !(x.path && x.path === r.path)));
      throw err;
    }
  }

  // ---------------------------------------------------------------- import audio

  /** Async imports belong to the document in which they were started. */
  importGuard() {
    const loads = this.loads;
    return () => {
      if (this.loads !== loads) throw new Error('Import cancelled because another project was opened.');
    };
  }

  /**
   * app.importAudio: decodes, stores the bytes, adds the sample and a channel
   * in one undo step. With `channel` (an existing channel id) the sample goes
   * to that channel instead (a sampler or audio channel keeps its type).
   */
  async importAudio(blob, { name, path = null, as = 'sampler', channel = null } = {}) {
    const check = this.importGuard();
    const fileName = name || blob.name || 'Audio';
    if (blob.size > MAX_IMPORT_BYTES) throw new Error(`"${fileName}" is ${mb(blob.size)}. Music Studio imports audio files up to ${mb(MAX_IMPORT_BYTES)}.`);
    const data = await blob.arrayBuffer();
    check();
    let decoded;
    try {
      decoded = await decodeAudio(data);
    } catch {
      throw new Error(`"${fileName}" could not be read as audio. Try WAV, MP3, OGG or FLAC.`);
    }
    check();
    const usedIds = sampleIdsInHistory(this.store, this.app.samples);
    let id, local = null, durable = false, discardRecovery;
    for (;;) {
      check();
      id = reserveId(usedIds);
      try {
        await this.lib.putSample(id, { data, name: fileName, type: blob.type || '', path }, { overwrite: false });
        local = id;
        durable = true;
        break;
      } catch (err) {
        if (err instanceof SampleExistsError) continue;
        if (err instanceof SampleRecoveryError) { local = err.local; discardRecovery = err.discard; }
        console.warn('Music Studio: could not keep the sample on this device.', err);
        break;
      }
    }
    let p, target;
    try {
      check();
      p = this.store.project;
      target = channel ? p.channels.find((c) => c.id === channel) : null;
      if (channel && !target) throw new Error('That channel no longer exists.');
    } catch (err) {
      if (discardRecovery) {
        if (!sampleIdsInHistory(this.store, this.app.samples).has(local)) discardRecovery();
      } else this.lib.dropTemporarySample?.(id);
      throw err;
    }
    const duration = decoded.channels[0].length / decoded.rate;
    const label = stripExtension(fileName).slice(0, 60) || 'Sample';
    const ref = { id, name: fileName.slice(0, 200), path, local, duration, rate: decoded.rate, channels: decoded.channels.length };
    this.app.samples.set(id, decoded);
    if (!durable && !path) this.temporarySampleNotice();
    if (target) {
      const type = target.type === 'sampler' || target.type === 'audio' ? target.type : 'sampler';
      this.store.apply(`Load ${label}`, (proj) => {
        let next = E.addSample(proj, ref).project;
        next = E.updateChannel(next, target.id, type === target.type ? { sample: id } : { sample: id, type, params: { ...defaultParams(type) } });
        return next;
      });
      return { sampleId: id, channelId: target.id, duration };
    }
    const insert = freeInsert(p);
    const ch = createChannel({ type: as === 'audio' ? 'audio' : 'sampler', name: label, sample: id, color: colorAt(p.channels.length), mixer: insert });
    const added = this.store.apply(`Import ${label}`, (proj) => {
      let next = E.addSample(proj, ref).project;
      const result = E.addChannel(next, ch);
      next = result.project;
      if (insert > 0) next = E.updateMixerTrack(next, insert, { name: ch.name, color: ch.color });
      return { project: next, id: result.id };
    });
    this.store.selectChannels([added.id]);
    return { sampleId: id, channelId: added.id, duration };
  }

  /** Imports an audio file already in Wandesk (the browser's My files). */
  async importAudioFromPath(path, opts = {}) {
    const check = this.importGuard();
    wandesk.requireSignedIn();
    // Check the size first: downloads count against the user's allowance.
    const size = (await wandesk.stat(path).catch(() => null))?.size;
    check();
    if (size > MAX_IMPORT_BYTES) throw new Error(`"${baseName(path)}" is ${mb(size)}. Music Studio imports audio files up to ${mb(MAX_IMPORT_BYTES)}.`);
    const blob = await wandesk.readFile(path);
    check();
    return this.importAudio(blob, { name: baseName(path), path, ...opts });
  }

  /** File > Import audio: from this device, or from Wandesk when signed in. */
  async importAudioCommand() {
    const check = this.importGuard();
    let source = 'device';
    if (this.hasDrive()) {
      source = await openDialog({
        title: 'Import audio',
        body: h('p', 'Add audio files as sampler channels. Choose where the files are.'),
        buttons: [
          { label: 'Cancel', value: null },
          { label: 'From WanDesk', value: 'wandesk' },
          { label: 'From this device', value: 'device', primary: true },
        ],
      });
      if (!source) return;
    }
    if (source === 'wandesk') {
      const items = await wandesk.pickFiles({ multiple: true, accept: AUDIO_EXTENSIONS });
      for (const item of items) {
        check();
        await this.runImport(() => this.importAudioFromPath(item.path), item.name);
      }
      return;
    }
    const files = await chooseFiles({ accept: AUDIO_ACCEPT, multiple: true });
    for (const f of files) {
      check();
      await this.runImport(() => this.importAudio(f, { name: f.name }), f.name);
    }
  }

  async runImport(fn, name) {
    try {
      const r = await fn();
      this.app.notify(`Imported ${name}`);
      return r;
    } catch (err) {
      this.app.notify(err?.message || `${name} could not be imported.`, { error: true });
      return null;
    }
  }

  // ---------------------------------------------------------------- MIDI

  async importMidiCommand() {
    const check = this.importGuard();
    const [file] = await chooseFiles({ accept: '.mid,.midi,audio/midi' });
    check();
    if (file) await this.importMidiBlob(file, file.name);
  }

  /** Adds a MIDI file (or pending download) to the project in one undo step. */
  async importMidiBlob(blob, name = 'MIDI') {
    const check = this.importGuard();
    blob = await blob;
    check();
    const bytes = await blob.arrayBuffer();
    check();
    const midi = readMidi(bytes);
    // Take the file's tempo only when the song is still empty.
    const useTempo = !this.store.project.clips.length;
    const label = stripExtension(name) || 'MIDI';
    const r = this.store.apply(`Import ${label}`, (p) => importMidi(p, midi, { name: label, useTempo }));
    if (r?.patternIds?.length) this.store.setPattern(r.patternIds[0]);
    const parts = r?.patternIds?.length || 0;
    this.app.notify(`Imported ${label}: ${parts} part${parts === 1 ? '' : 's'} on the playlist${useTempo ? ` at ${r.bpm} BPM` : ''}`);
    return r;
  }

  /** File > Export MIDI: the song or the current pattern as a Standard MIDI File. */
  async exportMidiCommand() {
    const hasSong = this.store.project.clips.some((c) => c.kind === 'pattern');
    const mode = await openDialog({
      title: 'Export MIDI',
      body: h('p', 'Writes a Standard MIDI File with one track per channel, for other music apps. Sounds and effects are not included.'),
      buttons: [
        { label: 'Cancel', value: null },
        { label: 'Current pattern', value: 'pattern', primary: !hasSong },
        ...(hasSong ? [{ label: 'Song', value: 'song', primary: true }] : []),
      ],
    });
    if (!mode) return;
    const p = this.store.project;
    const data = projectToMidi(p, { mode, patternId: this.store.view.pattern });
    if (!data.tracks.length) {
      this.app.notify(mode === 'song' ? 'The song has no notes to export.' : 'The pattern has no notes to export.', { error: true });
      return;
    }
    const bytes = writeMidi(data);
    const suffix = mode === 'pattern' ? ` - ${this.store.pattern.name}` : '';
    downloadBlob(new Blob([bytes], { type: 'audio/midi' }), `${safeFileName(p.name + suffix)}.mid`);
    this.app.notify('MIDI file downloaded');
  }
}
