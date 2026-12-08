import { AUTOSAVE_MODES, editorSettings } from '@visor/editor/settings/store';
import type { AutosaveMode } from '@visor/editor/settings/store';
import { Segment } from '@visor/ui/controls/controls';
import type { FC } from 'react';
import { Label, RadioGroup } from 'react-aria-components';
import { useStore } from 'zustand';

const LABELS: Record<AutosaveMode, string> = {
  off: 'Off',
  delay: 'After a second',
  leave: 'On leaving a file or window',
};

const isMode = (value: string): value is AutosaveMode =>
  AUTOSAVE_MODES.some((mode) => mode === value);

export const AutosaveChoice: FC = () => (
  <RadioGroup
    className="field"
    value={useStore(editorSettings, (state) => state.autosave)}
    onChange={(mode) => {
      if (isMode(mode)) editorSettings.setState({ autosave: mode });
    }}
    data-setting-field
    data-setting-id="editor.autosave"
  >
    <Label>Autosave</Label>
    <div className="segmented">
      {AUTOSAVE_MODES.map((mode) => (
        <Segment key={mode} value={mode}>
          {LABELS[mode]}
        </Segment>
      ))}
    </div>
  </RadioGroup>
);
