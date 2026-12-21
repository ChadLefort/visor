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

import { useCreateVm, useVms } from './hooks';
import './assets/vms.css';

type VmFieldProps = {
  value: string | undefined;
  onChange: (folder: string | undefined) => void;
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
    <div className="vm-new">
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

export const VmField: FC<VmFieldProps> = ({ value, onChange, isDisabled }) => {
  const available = useInstalledTools()?.vm !== false;
  const { data: vms = [] } = useVms(available);

  if (!available) {
    return (
      <p className="cron-hint" role="status">
        Install devvm from devvm.dev to run this cron&apos;s commands in a VM.
      </p>
    );
  }

  return (
    <RadioGroup
      className="field"
      value={value ?? NONE}
      onChange={(chosen) => onChange(chosen || undefined)}
      isDisabled={isDisabled}
    >
      <Label>Run in a VM</Label>
      <RadioField value={NONE}>
        <RadioButton className="radio-row">
          <span className="radio-indicator" aria-hidden="true" />
          No VM, runs as you
        </RadioButton>
      </RadioField>
      {vms.map((vm) => (
        <RadioField key={vm.folder} value={vm.folder}>
          <RadioButton className="radio-row">
            <span className="radio-indicator" aria-hidden="true" />
            {vm.folder.split('/').at(-1)}
          </RadioButton>
        </RadioField>
      ))}
      {value ? (
        <Text slot="description">
          Its commands run only in this VM, and it can&apos;t sign in as you: no pushing, pull
          requests, SSH or publishing.
        </Text>
      ) : null}
      <NewVm onMade={onChange} isDisabled={isDisabled} />
    </RadioGroup>
  );
};
