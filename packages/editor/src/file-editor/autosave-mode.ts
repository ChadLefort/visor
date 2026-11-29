import { useStore } from 'zustand';

import { editorSettings } from '../settings/store';
import type { AutosaveMode } from '../settings/store';

export const autosaveMode = () => editorSettings.getState().autosave;

export const setAutosaveMode = (autosave: AutosaveMode) => editorSettings.setState({ autosave });

export const useAutosaveMode = () => useStore(editorSettings, (state) => state.autosave);
