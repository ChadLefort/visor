import type { Project } from '@visor/shared/projects/projects';
import type { FC } from 'react';

import { useInstalledTools } from '~/web/data/installed-tools';

import { BlockedHosts } from './BlockedHosts';
import { BringBack } from './BringBack';
import { ChangedInBoth } from './ChangedInBoth';
import { DeleteVm } from './DeleteVm';
import { useKnownVms } from './hooks';
import { ProjectVmField } from './ProjectVmField';

type ProjectVmProps = {
  project: Project;
  value: string | null;
  onChange: (vm: string | null) => void;
  disabled: boolean;
};

export const ProjectVm: FC<ProjectVmProps> = ({ project, value, onChange, disabled }) => {
  const installed = useInstalledTools()?.vm === true;
  const vms = useKnownVms() ?? [];

  const vm =
    vms.find(({ folder }) => folder === project.vm) ??
    vms.find(({ folder }) => folder === project.path);

  if (!installed && !value) return null;

  return (
    <div className="project-vm">
      <ProjectVmField path={project.path} value={value} onChange={onChange} disabled={disabled} />
      {vm && (
        <>
          <div className="project-vm-actions">
            {vm.clone && <BringBack folder={vm.folder} />}
            <DeleteVm
              vm={vm}
              project={project}
              disabled={disabled}
              onDeleted={() => {
                if (value === vm.folder) onChange(null);
              }}
            />
          </div>
          {vm.clone && project.filesPicked && (
            <ChangedInBoth folder={vm.folder} project={project.path} />
          )}
          <BlockedHosts folder={vm.folder} />
        </>
      )}
    </div>
  );
};
