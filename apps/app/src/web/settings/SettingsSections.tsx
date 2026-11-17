import type { FC } from 'react';

import { PermissionsSection } from '@/web/settings/permissions/PermissionsSection';

import { CapabilitySettings } from './CapabilitySettings';
import { EditorSettings } from './editor/EditorSettings';
import { FolderSettings } from './FolderSettings';
import { NetworkSettings } from './NetworkSettings';
import { OrchestratorSettings } from './OrchestratorSettings';
import { PortSettings } from './PortSettings';
import type { SectionProps } from './sections';

export const EditorSection: FC<SectionProps> = ({ local, disabled }) => (
  <EditorSettings editor={local} saving={disabled} />
);

export const ToolSettings: FC<SectionProps> = (props) => (
  <>
    <CapabilitySettings {...props} />
    <FolderSettings {...props} />
  </>
);

export const AdvancedSettings: FC<SectionProps> = (props) => (
  <>
    <NetworkSettings {...props} />
    <PortSettings {...props} />
    <OrchestratorSettings {...props} />
  </>
);

export const MacPermissions: FC = () => <PermissionsSection settings />;
