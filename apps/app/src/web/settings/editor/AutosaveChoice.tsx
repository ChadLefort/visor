import { setAutosaveMode, useAutosaveMode } from '@visor/editor/file-editor/autosave-mode';
import { AUTOSAVE_MODES, type AutosaveMode } from '@visor/editor/settings/store';
import type { FC } from 'react';
import { Label, Radio, RadioGroup } from 'react-aria-components';

const LABELS: Record<AutosaveMode, string> = {
  off: 'Off',
  delay: 'After a second',
  leave: 'On leaving a file or window',
};

const isMode = (value: string): value is AutosaveMode =>
  AUTOSAVE_MODES.some((mode) => mode === value);

// Hand-written rather than Segmented, which would mark it horizontal and change its markup.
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
        <Radio className="segment" key={mode} value={mode}>
          {LABELS[mode]}
        </Radio>
      ))}
    </div>
  </RadioGroup>
);
