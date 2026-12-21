import type { LanguageSettings } from '@visor/shared/code/editor-settings';
import { latest, subscribeTo } from '@visor/ui/state/persisted';
import { useStore } from 'zustand';

import { editorSettings } from '../settings/store';

export const languageSettings = () => editorSettings.getState().languages;

export const setLanguageSettings = (languages: LanguageSettings) =>
  editorSettings.setState({ languages });

export const subscribeLanguageSettings = (listener: () => void) =>
  subscribeTo(editorSettings, (state) => state.languages, listener);

export const useLanguageSettings = () => useStore(editorSettings, (state) => state.languages);

export const languagesSeen = () => editorSettings.getState().languagesSeen;

export const noteLanguageSeen = (name: string) => {
  const seen = latest(editorSettings).languagesSeen;

  if (!seen.includes(name)) editorSettings.setState({ languagesSeen: [...seen, name].toSorted() });
};
