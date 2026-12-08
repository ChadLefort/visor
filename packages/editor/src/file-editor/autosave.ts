import { Debouncer } from '@tanstack/pacer/debouncer';

import { editorSettings } from '../settings/store';

type Readiness = 'save' | 'wait' | 'never';

type FileState = {
  readOnly: boolean;
  mixedEndings: boolean;
  vim: boolean;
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

export const autosaveReadiness = (file: FileState): Readiness => {
  const { dirty, saving, changedOnDisk, mode, prompt, pendingKeys } = file.status;

  if (file.readOnly || file.mixedEndings || !dirty || changedOnDisk) return 'never';

  if (saving || file.typing) return 'wait';

  return file.vim && (mode !== 'normal' || prompt || pendingKeys) ? 'wait' : 'save';
};

const QUIET_MS = 1000;

type Autosave = { readiness: () => Readiness; save: () => void; quietMs?: number };

export const startAutosave = ({ readiness, save, quietMs = QUIET_MS }: Autosave) => {
  const check = () => {
    if (editorSettings.getState().autosave !== 'delay') return;

    const now = readiness();

    if (now === 'save') save();
    else if (now === 'wait') quiet.maybeExecute();
  };

  const quiet = new Debouncer(check, { wait: quietMs });

  return {
    edited: quiet.maybeExecute,
    left: () => {
      quiet.cancel();

      if (editorSettings.getState().autosave !== 'off' && readiness() === 'save') save();
    },
    stop: quiet.cancel,
  };
};
