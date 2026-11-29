import { useStore } from 'zustand';

import { type AutosaveMode, editorSettings } from '../settings/store';

export const autosaveMode = () => editorSettings.getState().autosave;

export const setAutosaveMode = (autosave: AutosaveMode) => editorSettings.setState({ autosave });

export const useAutosaveMode = () => useStore(editorSettings, (state) => state.autosave);
