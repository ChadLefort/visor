import { EDITOR_LAUNCH_TIMEOUT_MS } from '@visor/shared/code/editor';

import { capture } from '~/server/processes/capture';

import { resolveEditorBinary } from './editor-binary';

export type EditorCommand = { binary: string; args: string[] };

export type EditorRunner = (command: EditorCommand) => Promise<string>;

export const runEditorCommand: EditorRunner = async ({ binary, args }) => {
  const executable = await resolveEditorBinary(binary);

  const result = await capture([executable, ...args], {
    timeout: EDITOR_LAUNCH_TIMEOUT_MS,
    maxBuffer: 1024 * 1024,
  }).catch(() => {
    throw new Error(`Could not launch ${binary}. Check that it is installed on this computer.`);
  });

  // Past the output limit it's stopped too, and that's a failed open rather than a slow one.
  if (result.signal !== null && !result.overLimit) {
    throw new Error(
      'The editor launcher timed out. Check the editor or SSH connection and try again.',
    );
  }

  if (!result.ok) {
    throw new Error(`${binary} could not open the project. Check its installation and SSH setup.`);
  }

  return result.stdout;
};
