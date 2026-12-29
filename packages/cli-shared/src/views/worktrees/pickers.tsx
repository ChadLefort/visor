import { Picker } from '@visor/cli-shared/popup/Picker';
import { runtimeLabel } from '@visor/shared/chats/ticket';
import type { WorkspaceRuntime } from '@visor/shared/chats/ticket';
import { VM_WORDS } from '@visor/shared/vms/vm-words';

type RunsInPickerProps = { name: string; onPick: (runtime: WorkspaceRuntime) => void };

export const RunsInPicker = ({ name, onPick }: RunsInPickerProps) => (
  <Picker
    title={`Where should ${name} run?`}
    wide
    searchable={false}
    items={[
      {
        id: 'host',
        label: runtimeLabel('host'),
        detail: 'Runs beside your own files',
        run: () => onPick('host'),
      },
      {
        id: 'vm',
        label: VM_WORDS.own.label,
        detail: VM_WORDS.own.description,
        run: () => onPick('vm'),
      },
    ]}
    empty=""
  />
);

type ProfilePickerProps = {
  name: string;
  profiles: Record<string, { description: string }>;
  onPick: (profile?: string) => void;
};

export const ProfilePicker = ({ name, profiles, onPick }: ProfilePickerProps) => (
  <Picker
    title={`What should ${name} start?`}
    wide
    searchable={false}
    items={[
      { id: 'none', label: 'Nothing yet', run: () => onPick() },
      ...Object.entries(profiles).map(([id, { description }]) => ({
        id: `profile ${id}`,
        label: id,
        detail: description,
        run: () => onPick(id),
      })),
    ]}
    empty=""
  />
);

type ServicesPickerProps = { services: string[]; onPick: (services: string[]) => void };

export const ServicesPicker = ({ services, onPick }: ServicesPickerProps) => (
  <Picker
    title="What should run?"
    about="Each brings what it depends on"
    items={[
      { id: 'all', label: 'Everything', run: () => onPick(services) },
      ...services.map((service) => ({
        id: `service ${service}`,
        label: service,
        run: () => onPick([service]),
      })),
    ]}
    empty=""
  />
);
