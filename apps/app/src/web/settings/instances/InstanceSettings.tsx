import { MAX_INSTANCES } from '@visor/shared/link/instances';
import type { Instance } from '@visor/shared/link/instances';
import { IconButton, Input } from '@visor/ui/controls/controls';
import { Plus, X } from 'lucide-react';
import type { FC } from 'react';
import { Button, Label, Text, TextField } from 'react-aria-components';

import { useDesktopBridge } from '~/web/shared/desktop-bridge';

import type { SettingsGroupProps } from '../draft';
import { useRememberedCount } from '../remembered-counts';
import type { SectionProps } from '../sections';
import { INSTANCE_COUNT_KEYS } from './count-keys';
import { InstanceBadgePicker } from './InstanceBadgePicker';
import { useLink } from './link-hooks';
import { LinkSettings } from './LinkSettings';
import { NearbySettings } from './NearbySettings';
import { SharingSettings } from './SharingSettings';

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

export const InstanceSettings: FC<SectionProps> = (props) => {
  const link = useLink();
  const wasLinked = useRememberedCount(INSTANCE_COUNT_KEYS.linkMembers, 0) > 0;
  const linked = link.data ? link.data.linked : wasLinked;
  const restart = useDesktopBridge()?.restartBackend;

  return (
    <fieldset className="settings-section">
      <legend>Instances</legend>
      <p className="settings-section-description">
        Other Visor instances the sidebar switches to. Each keeps its own chats, crons and projects.
      </p>
      <OwnInstance {...props} />
      {!linked && <OtherInstances {...props} onRestart={restart && (() => restart())} />}
      <SharingSettings />
      {props.snapshot.sharing && <NearbySettings />}
      <LinkSettings />
    </fieldset>
  );
};
