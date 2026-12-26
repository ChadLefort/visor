import { join } from 'node:path';

import {
  DEFAULT_EDITOR_PREFERENCES,
  EditorIdSchema,
  EditorPreferencesSchema,
} from '@visor/shared/code/editor';
import type { EditorId, EditorPreferences } from '@visor/shared/code/editor';
import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import * as z from 'zod/mini';

// Desktop-owned, never part of linked profile settings or a remote page's browser storage.
const FILE = 'desktop-editor.json';

const savedPreferences = (editor: EditorId) =>
  z.object({ ...EditorPreferencesSchema.shape, editor: z.catch(EditorIdSchema, editor) });

export const readEditorPreferences = async (
  root: string,
  editor: EditorId = DEFAULT_EDITOR_PREFERENCES.editor,
): Promise<EditorPreferences> => {
  try {
    const saved = z.safeParse(savedPreferences(editor), await Bun.file(join(root, FILE)).json());

    if (saved.success) return saved.data;
  } catch {
    // A missing or malformed preference starts with the safe local default.
  }

  return { editor, hosts: [] };
};

export const writeEditorPreferences = async (root: string, preferences: EditorPreferences) => {
  const parsed = z.safeParse(EditorPreferencesSchema, preferences);

  if (!parsed.success) throw new Error('Invalid editor preferences.');

  await writeFileAtomic(join(root, FILE), `${JSON.stringify(parsed.data)}\n`);
};
