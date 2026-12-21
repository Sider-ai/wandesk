// WanDesk SDK calls the file features need beyond src/persistence/wandesk.ts
// (multiple selection, directory picker, folder writes).
// https://next.wandesk.ai · /UI/showDirectoryPicker/ · /FS/write/
import type { Editor } from '../../editor';
import { preferredFileName, wandesk } from '../../persistence/cloud';

export interface CloudItem {
  path: string;
  name: string;
  isDir?: boolean;
  read(): Promise<Blob>;
}
type ExtendedWandesk = {
  fs: {
    write(path: string, data: Blob, options?: { overwrite?: boolean; dedupeName?: boolean; createMissingParents?: boolean }): Promise<CloudItem>;
    read(path: string): Promise<Blob>;
  };
  ui: {
    showOpenFilePicker(options: { accept?: string | string[]; multiple?: boolean }): Promise<CloudItem | CloudItem[]>;
    showSaveFilePicker(content: Blob, name: string): Promise<CloudItem>;
    showDirectoryPicker(options?: { multiple?: boolean }): Promise<CloudItem | CloudItem[]>;
  };
};
const api = () => wandesk() as unknown as ExtendedWandesk;

type WandeskFailure = { code?: unknown; message?: unknown; error?: { code?: unknown; message?: unknown } };
/** WanDesk calls reject with the service's error object ({ code, message }, or
 * the same under `error`) rather than an Error, which showed as
 * "[object Object]". This gives it an Error with the service's message. */
export function wandeskError(thrown: unknown): Error {
  if (thrown instanceof Error) return thrown;
  const x = (thrown && typeof thrown === 'object' ? thrown : {}) as WandeskFailure;
  const message = x.message ?? x.error?.message;
  const code = x.code ?? x.error?.code;
  const text = typeof message === 'string' && message ? message : typeof thrown === 'string' && thrown ? thrown : 'WanDesk could not complete the request.';
  return Object.assign(new Error(text), typeof code === 'string' ? { code } : {});
}
/** True when a WanDesk call failed because the file is not there (anymore). */
export function wandeskMissing(thrown: unknown) {
  const x = (thrown && typeof thrown === 'object' ? thrown : {}) as WandeskFailure;
  const code = String(x.code ?? x.error?.code ?? '');
  return code === 'subject_does_not_exist' || code === 'not_found' || /does not exist|not found|no such file/i.test(wandeskError(thrown).message);
}
const rethrow = (thrown: unknown): never => {
  throw wandeskError(thrown);
};

export const openAccept = '.photo,.psd,.psb,.tif,.tiff,.bmp,.dib,.gif,.ico,.cur,.tga,.pbm,.pgm,.ppm,.pnm,.pam,.svg,image/*';

export async function pickCloudFiles(multiple: boolean, accept = openAccept): Promise<CloudItem[]> {
  const r = await api().ui.showOpenFilePicker({ accept, multiple }).catch(rethrow);
  return Array.isArray(r) ? r : [r];
}
export async function pickCloudFolder(): Promise<CloudItem> {
  const r = await api().ui.showDirectoryPicker({ multiple: false }).catch(rethrow);
  return Array.isArray(r) ? r[0] : r;
}
/** Save picker; the promise never settles when the user cancels (WanDesk behavior).
 * The suggested name's extension follows Preferences → File Handling, as downloads do. */
export function cloudSaveAs(blob: Blob, name: string) {
  return api().ui.showSaveFilePicker(blob, preferredFileName(name)).catch(rethrow);
}
export function cloudWrite(path: string, blob: Blob, opts: { dedupeName?: boolean } = {}) {
  return api().fs.write(path, blob, { overwrite: !opts.dedupeName, dedupeName: !!opts.dedupeName, createMissingParents: true }).catch(rethrow);
}
export function cloudRead(path: string) {
  return api().fs.read(path).catch(rethrow);
}
/** Run what follows a WanDesk picker as a task of its own. The editor was
 * released while the picker was open, so another task may be running: wait
 * for it rather than drop the files that were picked (Editor.run does nothing
 * while busy). */
export async function runAfterPicker(e: Editor, task: () => Promise<void>) {
  while (e.busy) await e.idle;
  await e.run(task);
}
export function joinPath(dir: string, name: string) {
  return `${dir.replace(/\/+$/, '')}/${name}`;
}
