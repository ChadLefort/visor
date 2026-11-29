import { setViewPreference, useViewPreference } from '@visor/editor/file-editor/view-preferences';
import type { ViewPreference } from '@visor/editor/file-editor/view-preferences';
import type { FC } from 'react';
import { Switch } from 'react-aria-components';

type ViewSwitchProps = { label: string; preference: ViewPreference };

const ViewSwitch: FC<ViewSwitchProps> = ({ label, preference }) => (
  <Switch
    className="switch"
    isSelected={useViewPreference(preference)}
    data-setting-id={`editor.${preference}`}
    onChange={(on) => setViewPreference(preference, on)}
    data-setting-field
  >
    <span className="settings-switch-label" data-setting-label>
      <strong>{label}</strong>
    </span>
    <span className="switch-track" aria-hidden="true" />
  </Switch>
);

export const EditorViewSwitches: FC = () => (
  <>
    <ViewSwitch label="Word wrap" preference="wordWrap" />
    <ViewSwitch label="Relative line numbers" preference="relativeNumbers" />
    <ViewSwitch label="Indent guides" preference="indentGuides" />
    <ViewSwitch label="Breadcrumbs" preference="breadcrumbs" />
  </>
);
