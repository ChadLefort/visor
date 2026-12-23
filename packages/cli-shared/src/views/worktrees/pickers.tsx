import { Picker } from '@visor/cli-shared/popup/Picker';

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
