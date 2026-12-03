import { setAutosaveMode, useAutosaveMode } from '@visor/editor/file-editor/autosave-mode';
import { AUTOSAVE_MODES } from '@visor/editor/settings/store';
import type { AutosaveMode } from '@visor/editor/settings/store';
import { Segment } from '@visor/ui/controls/controls';
import type { FC } from 'react';
import { Label, RadioGroup } from 'react-aria-components';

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
    value={useAutosaveMode()}
    onChange={(mode) => {
      if (isMode(mode)) setAutosaveMode(mode);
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
