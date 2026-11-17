import type { FC } from 'react';

import { PermissionsSection } from '@/web/settings/permissions/PermissionsSection';

import { CapabilitySettings } from './CapabilitySettings';
import { EditorSettings } from './editor/EditorSettings';
import { FolderSettings } from './FolderSettings';
import { GeneralSettings } from './GeneralSettings';
import { OrchestratorSettings } from './OrchestratorSettings';
import { PortSettings } from './PortSettings';
import type { SectionProps } from './sections';
import { useToolTab } from './tool-tabs';
import { ToolTabs } from './ToolTabs';

export const EditorSection: FC<SectionProps> = ({ local, disabled }) => (
  <EditorSettings editor={local} saving={disabled} />
);

// One of the tools, skills and MCP servers at a time, with the folders they come from under each.
export const ToolSettings: FC<SectionProps> = (props) => {
  const tab = useToolTab();

  return (
    <>
      <ToolTabs current={tab} />
      <CapabilitySettings {...props} tab={tab} />
      <FolderSettings {...props} />
    </>
  );
};

export const AdvancedSettings: FC<SectionProps> = (props) => (
  <>
    <GeneralSettings {...props} />
    <PortSettings {...props} />
    <OrchestratorSettings {...props} />
  </>
);

export const MacPermissions: FC = () => <PermissionsSection settings />;
