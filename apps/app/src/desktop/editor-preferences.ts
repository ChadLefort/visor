import { join } from 'node:path';

import { DEFAULT_EDITOR_PREFERENCES, EditorPreferencesSchema } from '@visor/shared/code/editor';
import type { EditorPreferences } from '@visor/shared/code/editor';
import * as z from 'zod';

import { writeFileAtomic } from '~/server/files/write-atomic';

// Desktop-owned, never part of linked profile settings or a remote page's browser storage.
const FILE = 'desktop-editor.json';

export const readEditorPreferences = async (root: string): Promise<EditorPreferences> => {
  try {
    const value: unknown = await Bun.file(join(root, FILE)).json();

    if (z.validate(EditorPreferencesSchema, value)) return value;
  } catch {
    // A missing or malformed preference starts with the safe local default.
  }

  return { ...DEFAULT_EDITOR_PREFERENCES, hosts: [] };
};

export const writeEditorPreferences = async (root: string, preferences: EditorPreferences) => {
  if (!z.validate(EditorPreferencesSchema, preferences)) {
    throw new Error('Invalid editor preferences.');
  }

  await writeFileAtomic(join(root, FILE), `${JSON.stringify(preferences)}\n`);
};
