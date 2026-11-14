import { Debouncer } from '@tanstack/pacer/debouncer';

import { autosaveMode } from './autosave-mode';

/** What it takes to know a file can be saved now, or could once whoever's typing stops. */
type Readiness = 'save' | 'wait' | 'never';

type FileState = {
  readOnly: boolean;
  mixedEndings: boolean;
  vim: boolean;
  /** An input method or a suggestions menu is in the middle of something. */
  typing: boolean;
  status: {
    dirty: boolean;
    saving: boolean;
    changedOnDisk: boolean;
    mode: string;
    prompt?: unknown;
    pendingKeys?: unknown;
  };
};

/** Never over a conflict or in a read-only file, and in Vim only from a settled normal mode. */
export const autosaveReadiness = (file: FileState): Readiness => {
  const { dirty, saving, changedOnDisk, mode, prompt, pendingKeys } = file.status;

  if (file.readOnly || file.mixedEndings || !dirty || changedOnDisk) return 'never';

  if (saving || file.typing) return 'wait';

  return file.vim && (mode !== 'normal' || prompt || pendingKeys) ? 'wait' : 'save';
};

const QUIET_MS = 1000;

type Autosave = { readiness: () => Readiness; save: () => void; quietMs?: number };

/** Saves a while after the last edit, waiting for any typing to finish. A failure waits for an edit. */
export const startAutosave = ({ readiness, save, quietMs = QUIET_MS }: Autosave) => {
  const check = () => {
    if (autosaveMode() !== 'delay') return;

    const now = readiness();

    if (now === 'save') save();
    else if (now === 'wait') quiet.maybeExecute();
  };

  const quiet = new Debouncer(check, { wait: quietMs });

  return {
    edited: quiet.maybeExecute,
    // Anything still waiting goes now, since nothing else would save it once it's out of sight.
    left: () => {
      quiet.cancel();

      if (autosaveMode() !== 'off' && readiness() === 'save') save();
    },
    stop: quiet.cancel,
  };
};
