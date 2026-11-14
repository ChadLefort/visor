import { useStore } from 'zustand';

import { type AutosaveMode, editorSettings } from '../settings/store';

/** When Visor's editor saves by itself on this device. Off unless chosen. */
export const autosaveMode = () => editorSettings.getState().autosave;

export const setAutosaveMode = (autosave: AutosaveMode) => editorSettings.setState({ autosave });

export const useAutosaveMode = () => useStore(editorSettings, (state) => state.autosave);
