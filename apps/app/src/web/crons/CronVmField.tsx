import type { CronInput } from '@visor/shared/crons/crons';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { Input } from '@visor/ui/controls/controls';
import { useState } from 'react';
import type { FC } from 'react';
import {
  Button,
  Label,
  RadioButton,
  RadioField,
  RadioGroup,
  Text,
  TextField,
} from 'react-aria-components';

import { useInstalledTools } from '~/web/data/installed-tools';
import { useCreateVm, useVms } from '~/web/vms/hooks';

export type CronSandbox = Pick<CronInput, 'vm'> | undefined;

type CronVmFieldProps = {
  value: CronSandbox;
  onChange: (sandbox: CronSandbox) => void;
  isDisabled: boolean;
};

const NONE = '';

const NewVm: FC<{ onMade: (folder: string) => void; isDisabled: boolean }> = ({
  onMade,
  isDisabled,
}) => {
  const [name, setName] = useState('');
  const create = useCreateVm();

  return (
    <div className="cron-new-vm">
      <TextField
        value={name}
        onChange={setName}
        aria-label="New VM name"
        isDisabled={isDisabled || create.isPending}
      >
        <Input placeholder="new-vm-name" />
      </TextField>
      <Button
        className="button button-quiet"
        isDisabled={isDisabled || create.isPending || !name.trim()}
        onPress={() =>
          create.mutate(name.trim(), {
            onSuccess: (vm) => {
              setName('');
              onMade(vm.folder);
            },
          })
        }
      >
        {create.isPending ? 'Making…' : 'Make VM'}
      </Button>
      {create.isPending && (
        <Text className="cron-hint">
          The first VM builds devvm's image, which can take a while.
        </Text>
      )}
      {create.error && (
        <Text className="cron-hint" role="alert">
          {create.error.message}
        </Text>
      )}
    </div>
  );
};

export const CronVmField: FC<CronVmFieldProps> = ({ value, onChange, isDisabled }) => {
  const tools = useInstalledTools();
  const { data: vms = [] } = useVms(tools?.vm === true);
  const shared = vms.filter((vm) => !vm.clone);

  if (tools?.vm === false) {
    return (
      <p className="cron-hint" role="status">
        {tools.cli.includes('vm-copies')
          ? "Install devvm from devvm.dev to run this cron's commands in a VM."
          : "Update your Visor CLI to run this cron's commands in a VM. The one in use can't make VMs."}
      </p>
    );
  }

  return (
    <RadioGroup
      className="field"
      value={value ? (value.vm ?? null) : NONE}
      onChange={(folder) => onChange(folder === NONE ? undefined : { vm: folder })}
      isDisabled={isDisabled}
    >
      <Label>Run in a VM</Label>
      <RadioField value={NONE}>
        <RadioButton className="radio-row">
          <span className="radio-indicator" aria-hidden="true" />
          No VM, runs as you
        </RadioButton>
      </RadioField>
      {shared.map((vm) => (
        <RadioField key={vm.folder} value={vm.folder}>
          <RadioButton className="radio-row">
            <span className="radio-indicator" aria-hidden="true" />
            {repositoryName(vm.folder)}
          </RadioButton>
        </RadioField>
      ))}
      {value && (
        <Text slot="description">
          {value.vm
            ? "Its commands run only in this VM and use only the logins you've given devvm. Without one, pushing, pull requests, SSH and publishing fail."
            : "This cron is sandboxed, so it can't run commands until you pick a VM."}
        </Text>
      )}
      <NewVm onMade={(vm) => onChange({ vm })} isDisabled={isDisabled} />
    </RadioGroup>
  );
};
