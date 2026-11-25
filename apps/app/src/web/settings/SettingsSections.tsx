import type { FC } from 'react';

import { PermissionsSection } from '@/web/settings/permissions/PermissionsSection';

import { CapabilitySettings } from './CapabilitySettings';
import { EditorSettings } from './editor/EditorSettings';
import { ErrorReportSettings } from './ErrorReportSettings';
import { GeneralSettings } from './GeneralSettings';
import { OrchestratorSettings } from './OrchestratorSettings';
import { PortSettings } from './PortSettings';
import type { SectionProps } from './sections';
import { useToolTab } from './tool-tabs';
import { ToolTabs } from './ToolTabs';

export const EditorSection: FC<SectionProps> = ({ local, disabled }) => (
  <EditorSettings editor={local} saving={disabled} />
);

// One of the tools, skills and MCP servers at a time, under tabs.
export const ToolSettings: FC<SectionProps> = (props) => {
  const tab = useToolTab();

  return (
    <>
      <ToolTabs current={tab} />
      <CapabilitySettings {...props} tab={tab} />
    </>
  );
};

export const AdvancedSettings: FC<SectionProps> = (props) => (
  <>
    <GeneralSettings {...props} />
    <PortSettings {...props} />
    <OrchestratorSettings {...props} />
    <ErrorReportSettings {...props} />
  </>
);

export const MacPermissions: FC = () => <PermissionsSection />;
