import { Picker } from '@visor/cli-shared/popup/Picker';
import type { WorkspaceRuntime } from '@visor/shared/chats/ticket';
import { ticketRunsInChoices } from '@visor/shared/vms/runs-in';

type RunsInPickerProps = { name: string; onPick: (runtime: WorkspaceRuntime) => void };

export const RunsInPicker = ({ name, onPick }: RunsInPickerProps) => (
  <Picker
    title={`Where should ${name} run?`}
    wide
    searchable={false}
    items={ticketRunsInChoices({}).map(({ id, label, description, runtime }) => ({
      id,
      label,
      detail: description,
      run: () => onPick(runtime),
    }))}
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
