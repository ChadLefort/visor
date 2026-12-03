import { createCodeFile, saveCodeFile } from '../queries';
import { editorSettings } from '../settings/store';

const MAX_SAVE_BYTES = 2 * 1024 * 1024;

export const writeTarget = (argString = '') => {
  const [, bang = '', path = ''] = /^\s*(!?)\s*(.*?)\s*$/.exec(argString) ?? [];

  // Vim's name for the file that's open, which is only saving it.
  return { overwrite: Boolean(bang), path: path === '%' ? '' : path };
};

type NewFile = { folder: string; path: string; text: string };

export const writeNewFile = async ({ folder: directory, path, text }: NewFile) => {
  if (new TextEncoder().encode(text).byteLength > MAX_SAVE_BYTES) {
    throw new Error('Visor can only save files up to 2 MB.');
  }

  const made = await createCodeFile(directory, path.replace(/^\.\//, ''));

  return saveCodeFile({
    folder: directory,
    path: made.path,
    text,
    revision: made.revision,
    format: editorSettings.getState().formatOnSave,
  });
};
