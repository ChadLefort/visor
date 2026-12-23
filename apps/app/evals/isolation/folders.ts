import { homedir } from 'node:os';
import { join } from 'node:path';

const LABEL = /^[\w.-]+$/;

export const runFolders = (label: string) => {
  if (!LABEL.test(label)) throw new Error('A label has only letters, digits, dots and dashes.');

  return {
    results: join(homedir(), '.visor-eval', label),
    work: join(homedir(), 'visor-eval-work', label),
  };
};

export type RunFolders = ReturnType<typeof runFolders>;
