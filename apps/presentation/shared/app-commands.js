import { createRegistry } from './tool-registry.mjs';

// Each app bundles its own React. Keep one exposed API and read the latest committed UI.
export function useAppCommands(React, state, register) {
  const current = React.useRef(state);
  const [commit, setCommit] = React.useState(null);
  React.useLayoutEffect(() => { current.current = state; });
  React.useLayoutEffect(() => { commit?.(); }, [commit]);

  React.useEffect(() => {
    const defs = [];
    const add = (id, summary, args, run, write = false) => {
      defs.push({ id, write, group: id.split('.')[0], summary, args, run: args => run(current.current, args) });
    };
    register(add, (...params) => add(...params, true));
    const { commands, exec } = createRegistry(() => defs);
    let writing = false;
    // Resolve mutations after React commits so an immediately chained query sees the change.
    async function execute(id, args) {
      if (!defs.some(d => d.id === id && d.write)) return exec(id, args);
      if (writing) throw new Error('Another operation is in progress');
      writing = true;
      try {
        const result = await exec(id, args);
        await new Promise(resolve => setCommit(() => resolve));
        return result;
      } finally {
        writing = false;
      }
    }
    window.wandesk?.app?.expose?.({
      commands, exec: execute,
      overview: () => execute('project.overview'),
      saveToCloud: () => execute('project.save'),
    });
  }, [register]);
}
