import type { FC } from 'react';
import { Text } from 'react-aria-components';

import { useInstalledTools } from '~/web/data/installed-tools';

import { ToggleField } from './ToggleField';

type CronVmFieldProps = {
  inVm: boolean;
  project: string | undefined;
  onChange: (inVm: boolean) => void;
  isDisabled: boolean;
};

const LOGINS = "It has only the logins you've given devvm.";

export const CronVmField: FC<CronVmFieldProps> = ({ inVm, project, onChange, isDisabled }) => {
  const tools = useInstalledTools();
  const missing = tools?.vm === false;

  return (
    <ToggleField
      label="Run in a VM"
      isSelected={inVm}
      onChange={onChange}
      isDisabled={isDisabled || (missing && !inVm)}
    >
      {missing && (
        <Text slot="description" className="cron-hint">
          {tools.cli.includes('vm-copies')
            ? 'Install devvm from devvm.dev to run this cron in a VM.'
            : "Update your Visor CLI to run this cron in a VM. The one in use can't make VMs."}
        </Text>
      )}
      {!missing && inVm && (
        <Text slot="description" className="cron-hint">
          {project
            ? `Each run works in the project's VM, which Visor makes if there isn't one. ${LOGINS}`
            : `Each run works in a VM that crons without a project share. ${LOGINS}`}
        </Text>
      )}
    </ToggleField>
  );
};
