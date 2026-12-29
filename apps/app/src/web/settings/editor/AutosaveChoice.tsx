import { editorSettings } from '@visor/editor/settings/store';
import { AUTOSAVE_LABELS, AUTOSAVE_MODES } from '@visor/shared/code/editor-settings';
import { Segmented } from '@visor/ui/controls/Segmented';
import type { FC } from 'react';
import { useStore } from 'zustand';

const OPTIONS = AUTOSAVE_MODES.map((id) => ({ id, label: AUTOSAVE_LABELS[id] }));

export const AutosaveChoice: FC = () => (
  <Segmented
    label="Autosave"
    data-setting-id="editor.autosave"
    options={OPTIONS}
    value={useStore(editorSettings, (state) => state.autosave)}
    onChange={(autosave) => editorSettings.setState({ autosave })}
  />
);
