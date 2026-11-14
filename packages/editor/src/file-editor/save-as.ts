import { createCodeFile, saveCodeFile } from '../queries';
import { editorSettings } from '../settings/store';

const MAX_SAVE_BYTES = 2 * 1024 * 1024;

/** What `:w` was given: a `!`, a path, or both. */
export const writeTarget = (argString = '') => {
  const [, bang = '', path = ''] = /^\s*(!?)\s*(.*?)\s*$/.exec(argString) ?? [];

  // Vim's name for the file that's open, which is only saving it.
  return { overwrite: Boolean(bang), path: path === '%' ? '' : path };
};

type NewFile = { folder: string; path: string; text: string };

/**
 * The text as a new file, through the same checks as any new file and then any save, so it never
 * replaces one. It's weighed first, rather than leaving an empty file behind when the save refuses.
 */
export const writeNewFile = async ({ folder, path, text }: NewFile) => {
  if (new TextEncoder().encode(text).byteLength > MAX_SAVE_BYTES)
    throw new Error('Visor can only save files up to 2 MB.');

  // The tree only knows a path as written with nothing in front of it.
  const made = await createCodeFile(folder, path.replace(/^\.\//, ''));

  return saveCodeFile({
    folder,
    path: made.path,
    text,
    revision: made.revision,
    format: editorSettings.getState().formatOnSave,
  });
};
