type FileInfo = { path: string; name: string };
type Desktop = {
  fs: {
    write(path: string, body: Blob | string, options: Record<string, boolean>): Promise<FileInfo>;
    rename(path: string, name: string): Promise<FileInfo>;
  };
  ui: { onWindowClose(fn: () => Promise<void>): void };
  exit(): void;
};

const desktop = () => (globalThis as typeof globalThis & { wandesk: Desktop }).wandesk;

export function createFile(folder: string, name: string, body: Blob | string) {
  const clean = name.replace(/[\\/:*?"<>|]/g, '_').trim();
  return desktop().fs.write(`${folder}/${clean}`, body, {
    createMissingParents: true, dedupeName: true, overwrite: false,
  });
}

export function renameFile(path: string, name: string) {
  return desktop().fs.rename(path, name);
}

export function closeAfterSync(flush: () => Promise<boolean>) {
  desktop()?.ui?.onWindowClose?.(async () => {
    document.activeElement instanceof HTMLElement && document.activeElement.blur();
    if (await flush()) desktop().exit();
  });
}
