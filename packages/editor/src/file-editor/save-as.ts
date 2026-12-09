import { CODE_TOO_BIG_TO_SAVE, MAX_CODE_FILE_BYTES } from '@visor/shared/code/code';

import { createCodeFile, saveCodeFile } from '../queries';
import { editorSettings } from '../settings/store';

export const writeTarget = (argString = '') => {
  const [, bang = '', path = ''] = /^\s*(!?)\s*(.*?)\s*$/.exec(argString) ?? [];

  // Vim's name for the file that's open, which is only saving it.
  return { overwrite: Boolean(bang), path: path === '%' ? '' : path };
};

type NewFile = { folder: string; path: string; text: string };

export const writeNewFile = async ({ folder: directory, path, text }: NewFile) => {
  // oxlint-disable-next-line visor/comments -- the server refuses oversized saves after the file exists
  // Checked before the file is made, so a save the server would refuse leaves no empty file behind.
  if (new TextEncoder().encode(text).byteLength > MAX_CODE_FILE_BYTES) {
    throw new Error(CODE_TOO_BIG_TO_SAVE);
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
