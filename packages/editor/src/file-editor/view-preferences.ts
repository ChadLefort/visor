import { subscribeTo } from '@visor/ui/state/persisted';
import { useStore } from 'zustand';

import { type EditorSettings, editorSettings } from '../settings/store';

/** How files are shown on this device, like Format on save. */
export type ViewPreference = keyof Pick<
  EditorSettings,
  'wordWrap' | 'relativeNumbers' | 'indentGuides' | 'breadcrumbs' | 'symbolMap'
>;

export const viewPreference = (name: ViewPreference) => editorSettings.getState()[name];

export const setViewPreference = (name: ViewPreference, on: boolean) => {
  const change: Partial<EditorSettings> = {};

  change[name] = on;
  editorSettings.setState(change);
};

export const followViewPreference = (name: ViewPreference, listener: () => void) =>
  subscribeTo(editorSettings, (state) => state[name], listener);

export const useViewPreference = (name: ViewPreference) =>
  useStore(editorSettings, (state) => state[name]);
