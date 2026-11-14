import { latest, subscribeTo } from '@visor/ui/state/persisted';
import { useStore } from 'zustand';

import { editorSettings, type LanguageSettings } from '../settings/store';

/** What's chosen for each language. Kept the same object until it changes, for React. */
export const languageSettings = () => editorSettings.getState().languages;

export const setLanguageSettings = (languages: LanguageSettings) =>
  editorSettings.setState({ languages });

export const subscribeLanguageSettings = (listener: () => void) =>
  subscribeTo(editorSettings, (state) => state.languages, listener);

export const useLanguageSettings = () => useStore(editorSettings, (state) => state.languages);

/** The languages of files opened on this device, which are what Settings offers to add. */
export const languagesSeen = () => editorSettings.getState().languagesSeen;

export const noteLanguageSeen = (name: string) => {
  const seen = latest(editorSettings).languagesSeen;

  if (!seen.includes(name)) editorSettings.setState({ languagesSeen: [...seen, name].toSorted() });
};
