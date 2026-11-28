import { type FC, lazy, Suspense, use } from 'react';
import { Form } from 'react-aria-components';

import { PermissionsSection } from '@/web/settings/permissions/PermissionsSection';

import { CapabilitySettings } from './CapabilitySettings';
import { SettingsDraftContext } from './draft-context';
import { EditorSettings } from './editor/EditorSettings';
import { ErrorReportSettings } from './ErrorReportSettings';
import { GeneralSettings } from './GeneralSettings';
import { OrchestratorSettings } from './OrchestratorSettings';
import { PortSettings } from './PortSettings';
import type { SectionProps } from './sections';
import { useToolTab } from './tool-tabs';
import { ToolTabs } from './ToolTabs';

const McpClients = lazy(() =>
  import('./McpClients').then((module) => ({ default: module.McpClients })),
);

export const EditorSection: FC<SectionProps> = ({ local, disabled }) => (
  <EditorSettings editor={local} saving={disabled} />
);

// One of the tools, skills and MCP servers at a time, under tabs. MCP clients have a form of their
// own, so they sit after the settings form rather than in it.
export const ToolSettings: FC<SectionProps> = (props) => {
  const tab = useToolTab();
  const draft = use(SettingsDraftContext);

  return (
    <>
      <Form className="settings-form" onSubmit={draft?.submit}>
        <ToolTabs current={tab} />
        <CapabilitySettings {...props} tab={tab} />
      </Form>
      {tab === 'mcp' && (
        <Suspense fallback={null}>
          <McpClients />
        </Suspense>
      )}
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
