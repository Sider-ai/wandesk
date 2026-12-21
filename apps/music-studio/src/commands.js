import { createRegistry } from '../shared/command-registry.js';
import { addPattern, addNotes, addClips } from './model/edits.js';
import { createNote } from './model/project.js';

export function studioCommands(app) {
  const { store, engine } = app;
  const overview = () => {
    const { name, bpm, tracks, channels, patterns } = store.project;
    const brief = ({ id, name, type }) => ({ id, name, type });
    return { title: name, bpm, tracks: tracks.length, channels: channels.map(brief),
      patterns: patterns.map(brief), patternId: store.view.pattern, mode: engine.mode };
  };
  function pattern(id) {
    if (!store.project.patterns.some(p => p.id === id)) throw new Error('Unknown pattern');
    return id;
  }
  return createRegistry({
    overview, saveToCloud: () => app.files.save(),
    undo: () => { store.undo(); }, redo: () => { store.redo(); },
  }, add => {
    add('project.tempo', 'Set project tempo', { bpm: '10..522' }, ({ bpm }) => {
      if (!Number.isFinite(bpm) || bpm < 10 || bpm > 522) throw new Error('Expected 10..522 BPM');
      app.setTempo(bpm);
      return { bpm: store.project.bpm };
    });
    add('channel.add', 'Add an instrument to the rack', { type: 'synth|drum', name: 'string?' }, ({ type = 'synth', name }) => {
      if (!['synth', 'drum'].includes(type)) throw new Error('Expected synth or drum');
      return { channelId: app.addChannel({ type, name }) };
    });
    add('pattern.add', 'Create and select an empty pattern', { name: 'string?' }, ({ name }) => {
      const { id } = store.apply('Add pattern', p => addPattern(p, { name }));
      store.setPattern(id);
      return { patternId: id };
    });
    add('pattern.notes', 'Append MIDI notes in ticks', {
      patternId: 'string? (current)', channelId: 'string', notes: '{key:0..127,pos:int,len:int,vel?:0..1}[]',
    }, ({ patternId = store.view.pattern, channelId, notes }) => {
      pattern(patternId);
      if (!store.project.channels.some(c => c.id === channelId && c.type !== 'audio')) throw new Error('Expected an instrument channel');
      if (!Array.isArray(notes) || !notes.length || !notes.every(({ key, pos, len, vel = 0.78 }) =>
        Number.isInteger(key) && key >= 0 && key <= 127 && Number.isInteger(pos) && pos >= 0 &&
        Number.isInteger(len) && len > 0 && Number.isFinite(vel) && vel >= 0 && vel <= 1)) throw new Error('Invalid notes');
      store.apply('Add notes', p => addNotes(p, patternId, channelId, notes.map(createNote)));
      return { added: notes.length };
    });
    add('playlist.place', 'Place a pattern clip in the song', {
      patternId: 'string? (current)', track: 'zero-based index?', start: 'ticks?', len: 'ticks?',
    }, ({ patternId = store.view.pattern, track = 0, start = 0, len = 384 }) => {
      pattern(patternId);
      if (![track, start, len].every(Number.isInteger) || !store.project.tracks[track] || start < 0 || len <= 0)
        throw new Error('Invalid track or clip timing');
      const { ids } = store.apply('Place pattern', p => addClips(p, [{ ref: patternId, track, start, len }]));
      return { clipId: ids[0] };
    });
    add('transport.play', 'Start playback', { mode: 'pattern|song?' }, async ({ mode = engine.mode }) => {
      if (!['pattern', 'song'].includes(mode)) throw new Error('Expected pattern or song');
      app.setMode(mode);
      await engine.play();
    });
    add('transport.stop', 'Stop playback', {}, () => { engine.stop(); });
  });
}
