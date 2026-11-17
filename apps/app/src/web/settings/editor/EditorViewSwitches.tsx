import {
  setViewPreference,
  useViewPreference,
  type ViewPreference,
} from '@visor/editor/file-editor/view-preferences';
import type { FC } from 'react';

import { SettingSwitch } from '../SettingSwitch';

type ViewSwitchProps = { label: string; preference: ViewPreference };

const ViewSwitch: FC<ViewSwitchProps> = ({ label, preference }) => (
  <SettingSwitch
    isSelected={useViewPreference(preference)}
    setting={`editor.${preference}`}
    onChange={(on) => setViewPreference(preference, on)}
    label={label}
  />
);

export const EditorViewSwitches: FC = () => (
  <>
    <ViewSwitch label="Word wrap" preference="wordWrap" />
    <ViewSwitch label="Relative line numbers" preference="relativeNumbers" />
    <ViewSwitch label="Indent guides" preference="indentGuides" />
    <ViewSwitch label="Breadcrumbs" preference="breadcrumbs" />
  </>
);
