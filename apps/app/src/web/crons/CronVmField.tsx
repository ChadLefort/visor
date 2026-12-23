import { VM_WORDS } from '@visor/shared/vms/vm-words';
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

const WORDS = VM_WORDS.cron;

export const CronVmField: FC<CronVmFieldProps> = ({ inVm, project, onChange, isDisabled }) => {
  const tools = useInstalledTools();
  const missing = tools?.vm === false;

  return (
    <ToggleField
      label={WORDS.label}
      isSelected={inVm}
      onChange={onChange}
      isDisabled={isDisabled || (missing && !inVm)}
    >
      {missing && (
        <Text slot="description" className="cron-hint">
          {tools.cli.includes('vm-copies') ? WORDS.install : WORDS.update}
        </Text>
      )}
      {!missing && inVm && (
        <Text slot="description" className="cron-hint">
          {project ? WORDS.project : WORDS.shared}
        </Text>
      )}
    </ToggleField>
  );
};
