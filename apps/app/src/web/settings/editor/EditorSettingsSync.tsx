import { editorSettings } from '@visor/editor/settings/store';
import {
  DEFAULT_EDITOR_SETTINGS,
  SharedEditorSettingsSchema,
} from '@visor/shared/code/editor-settings';
import type { EditorSettings, SharedEditorSettings } from '@visor/shared/code/editor-settings';
import { useEffect, useEffectEvent } from 'react';

import { useSession } from '~/web/auth/queries';
import { useSettingChanges } from '~/web/settings/setting-changes';
import { useSettings } from '~/web/settings/useSettings';

// Parsing drops the languages this device has opened, which stay on it.
const shared = (settings: EditorSettings): SharedEditorSettings =>
  SharedEditorSettingsSchema.parse(settings);

const sameSettings = (a: SharedEditorSettings, b: SharedEditorSettings) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * The server owns the editor's settings: what it saved goes into every open editor as it arrives,
 * including a change made in the Mac app or on another device, and a change made here goes to it.
 */
const useEditorSettingsSync = () => {
  const settings = useSettings().data?.settings;
  const { set } = useSettingChanges();
  // Nothing saved means the defaults, here as in the Mac app; undefined means not read yet.
  const owned = settings && shared({ ...DEFAULT_EDITOR_SETTINGS, ...settings.editor });
  const key = owned && JSON.stringify(owned);

  const send = useEffectEvent((next: SharedEditorSettings) => {
    if (!owned || !sameSettings(next, owned)) set('editor', next, 'save the editor settings');
  });

  useEffect(() => {
    if (key === undefined) return;

    const next = SharedEditorSettingsSchema.parse(JSON.parse(key));

    if (!sameSettings(shared(editorSettings.getState()), next)) editorSettings.setState(next);
  }, [key]);

  useEffect(
    () =>
      editorSettings.subscribe((next, previous) => {
        if (!sameSettings(shared(next), shared(previous))) send(shared(next));
      }),
    [],
  );
};

const SignedInEditorSettingsSync = () => {
  useEditorSettingsSync();

  return null;
};

export const EditorSettingsSync = () => {
  const session = useSession().data;

  return session?.authenticated || session?.requiresAuth === false ? (
    <SignedInEditorSettingsSync />
  ) : null;
};
