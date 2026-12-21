// Keep one exposed API across renders. Wait for the commit after each command
// so a second call in the same script sees the first call's state changes.
export function useExposedCommands({ useLayoutEffect, useRef, useState }, api) {
  const current = useRef(api);
  const [commit, setCommit] = useState(null);
  useLayoutEffect(() => { current.current = api; });
  useLayoutEffect(() => { commit?.resolve(); }, [commit]);
  useLayoutEffect(() => {
    let tail = Promise.resolve();
    window.wandesk?.app?.expose?.({
      overview: () => current.current.overview(),
      commands: query => current.current.commands(query),
      exec(id, args) {
        const run = tail.then(async () => {
          const result = await current.current.exec(id, args);
          await new Promise(resolve => setCommit({ resolve }));
          return result;
        });
        tail = run.catch(() => {});
        return run;
      },
    });
  }, []);
}
