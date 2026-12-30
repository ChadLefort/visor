import { runsInLabel, vmChoices, withVmInUse } from '@visor/shared/vms/runs-in';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { SelectField } from '@visor/ui/controls/SelectField';
import type { FC } from 'react';

import { useKnownVms } from './hooks';

const HOST = 'host';

type ProjectVmFieldProps = {
  path: string;
  value: string | null;
  onChange: (vm: string | null) => void;
  disabled: boolean;
};

export const ProjectVmField: FC<ProjectVmFieldProps> = ({ path, value, onChange, disabled }) => {
  const choices = withVmInUse(vmChoices(useKnownVms(), path), value);

  return (
    <SelectField
      label={VM_WORDS.runsIn}
      items={[
        { id: HOST, name: runsInLabel(null) },
        ...choices.map(({ folder, label }) => ({ id: folder, name: label })),
      ]}
      value={value ?? HOST}
      onChange={(folder) => onChange(folder === HOST ? null : folder)}
      isDisabled={disabled}
      description={VM_WORDS.project}
    />
  );
};
