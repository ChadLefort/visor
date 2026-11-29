import { setViewPreference, useViewPreference } from '@visor/editor/file-editor/view-preferences';
import type { ViewPreference } from '@visor/editor/file-editor/view-preferences';
import type { FC } from 'react';
import { SwitchButton, SwitchField } from 'react-aria-components';

type ViewSwitchProps = { label: string; preference: ViewPreference };

const ViewSwitch: FC<ViewSwitchProps> = ({ label, preference }) => (
  <SwitchField
    isSelected={useViewPreference(preference)}
    onChange={(on) => setViewPreference(preference, on)}
  >
    <SwitchButton className="switch" data-setting-id={`editor.${preference}`} data-setting-field>
      <span className="settings-switch-label" data-setting-label>
        <strong>{label}</strong>
      </span>
      <span className="switch-track" aria-hidden="true" />
    </SwitchButton>
  </SwitchField>
);

export const EditorViewSwitches: FC = () => (
  <>
    <ViewSwitch label="Word wrap" preference="wordWrap" />
    <ViewSwitch label="Relative line numbers" preference="relativeNumbers" />
    <ViewSwitch label="Indent guides" preference="indentGuides" />
    <ViewSwitch label="Breadcrumbs" preference="breadcrumbs" />
  </>
);
