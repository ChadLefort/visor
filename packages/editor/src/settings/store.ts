import {
  DEFAULT_EDITOR_SETTINGS,
  EDITOR_SETTINGS_KEY,
  EditorSettingsPatchSchema,
} from '@visor/shared/code/editor-settings';
import type { EditorSettings } from '@visor/shared/code/editor-settings';
import { persistedStore } from '@visor/ui/state/persisted';

export const editorSettings = persistedStore<EditorSettings>({
  key: EDITOR_SETTINGS_KEY,
  defaults: DEFAULT_EDITOR_SETTINGS,
  schema: EditorSettingsPatchSchema,
});
