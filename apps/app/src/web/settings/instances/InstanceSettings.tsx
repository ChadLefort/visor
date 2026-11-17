import {
  type Instance,
  instanceShortName,
  InstanceShortNameSchema,
  MAX_INSTANCES,
  MAX_SHORT_NAME,
} from '@visor/shared/instances';
import { Button, IconButton, Input } from '@visor/ui/controls';
import { InstanceMark } from '@visor/ui/InstanceMark';
import { Plus, X } from 'lucide-react';
import type { FC } from 'react';
import { FieldError, Label, Text, TextField } from 'react-aria-components';
import * as z from 'zod/mini';

import { useDesktopRestart } from '@/web/commands/useDesktopMenu';

import { optionalText, type SettingsGroupProps } from '../draft';
import { InstanceBadgePicker } from './InstanceBadgePicker';
import { useLink } from './link-hooks';
import { LinkSettings } from './LinkSettings';

// What tight rows on the other instances call this one, with the mark they'll show as it's typed.
const ShortName: FC<SettingsGroupProps> = ({ value, onChange, disabled }) => {
  const name = value.instanceName || 'Visor';
  const typed = value.instanceShortName?.trim();

  return (
    <TextField
      className="field settings-instance-short"
      name="instanceShortName"
      data-setting-id="instanceShortName"
      value={value.instanceShortName ?? ''}
      onChange={(short) => onChange({ instanceShortName: optionalText(short) })}
      isDisabled={disabled}
      maxLength={MAX_SHORT_NAME}
      validate={(short) =>
        !short.trim() || z.safeParse(InstanceShortNameSchema, short.trim()).success
          ? null
          : 'Use letters, digits, or . + # & _ -'
      }
      data-setting-field
    >
      <Label>Short name</Label>
      <span className="settings-instance-short-row">
        <Input placeholder={instanceShortName({ name })} />
        <InstanceMark
          name={name}
          shortName={
            typed && z.safeParse(InstanceShortNameSchema, typed).success ? typed : undefined
          }
          color={value.instanceColor}
          icon={value.instanceIcon}
        />
      </span>
      <Text slot="description">Up to 5 characters, shown in tight rows.</Text>
      <FieldError />
    </TextField>
  );
};

const OwnInstance: FC<SettingsGroupProps> = ({ value, onChange, disabled }) => (
  <div className="settings-instance-own">
    <TextField
      className="field"
      value={value.instanceName ?? ''}
      data-setting-id="instanceName"
      onChange={(instanceName) => onChange({ instanceName })}
      isDisabled={disabled}
      maxLength={40}
      data-setting-field
    >
      <Label>This instance's name</Label>
      <Input placeholder="Tower" />
      <Text slot="description">Shown in the switcher.</Text>
    </TextField>
    <InstanceBadgePicker
      name={value.instanceName ?? ''}
      color={value.instanceColor}
      icon={value.instanceIcon}
      onColorChange={(instanceColor) => onChange({ instanceColor })}
      onIconChange={(instanceIcon) => onChange({ instanceIcon })}
      disabled={disabled}
    />
    <ShortName {...{ value, onChange, disabled }} />
  </div>
);

type InstanceRowProps = {
  instance: Instance;
  onChange: (patch: Partial<Instance>) => void;
  onRemove: () => void;
  disabled: boolean;
};

const InstanceRow: FC<InstanceRowProps> = ({ instance, onChange, onRemove, disabled }) => (
  <div className="settings-instance">
    <TextField
      className="field"
      value={instance.name}
      data-setting-id="instances.name"
      onChange={(name) => onChange({ name })}
      isDisabled={disabled}
      maxLength={40}
      data-setting-field
    >
      <Label>Name</Label>
      <Input />
    </TextField>
    <TextField
      className="field"
      value={instance.url}
      data-setting-id="instances.address"
      onChange={(url) => onChange({ url })}
      isDisabled={disabled}
      maxLength={2048}
      data-setting-field
    >
      <Label>Address</Label>
      <Input placeholder="https://pi.example.com" />
    </TextField>
    <InstanceBadgePicker
      name={instance.name}
      color={instance.color}
      icon={instance.icon}
      onColorChange={(color) => onChange({ color })}
      onIconChange={(icon) => onChange({ icon })}
      disabled={disabled}
    />
    <IconButton
      label={`Remove ${instance.name || 'this instance'}`}
      onPress={onRemove}
      isDisabled={disabled}
    >
      <X size={16} />
    </IconButton>
  </div>
);

type OtherInstancesProps = SettingsGroupProps & { onRestart?: () => void };

const OtherInstances: FC<OtherInstancesProps> = ({ value, onChange, disabled, onRestart }) => {
  const instances = value.instances ?? [];

  const change = (index: number, patch: Partial<Instance>) =>
    onChange({
      instances: instances.map((instance, at) => {
        if (at !== index) return instance;

        const { icon, ...rest } = { ...instance, ...patch };

        return icon ? { ...rest, icon } : rest;
      }),
    });

  return (
    <>
      {instances.map((instance, index) => (
        <InstanceRow
          // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Keying on the text would remount the row while it's being typed.
          key={index}
          instance={instance}
          onChange={(patch) => change(index, patch)}
          onRemove={() => onChange({ instances: instances.filter((_, at) => at !== index) })}
          disabled={disabled}
        />
      ))}
      <div className="settings-actions">
        {instances.length < MAX_INSTANCES && (
          <Button
            className="button"
            onPress={() => onChange({ instances: [...instances, { name: '', url: '' }] })}
            isDisabled={disabled}
          >
            <Plus size={16} />
            Add an instance
          </Button>
        )}
        {onRestart && (
          <Button className="button" onPress={onRestart}>
            Restart this backend
          </Button>
        )}
      </div>
    </>
  );
};

export const InstanceSettings: FC<SettingsGroupProps> = (props) => {
  const linked = useLink().data?.linked === true;
  const restart = useDesktopRestart();

  return (
    <fieldset className="settings-section">
      <legend>Instances</legend>
      <p className="settings-section-description">
        Other Visor instances the sidebar switches to. Each keeps its own chats, crons and projects.
      </p>
      <OwnInstance {...props} />
      {/* Linked instances keep the list themselves. */}
      {!linked && <OtherInstances {...props} onRestart={restart && (() => restart())} />}
      <LinkSettings />
    </fieldset>
  );
};
