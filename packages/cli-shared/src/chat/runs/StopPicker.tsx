import { Picker } from '@visor/cli-shared/popup/Picker';

type Stage = { id: string; name: string };

type StopPickerProps = {
  about: string;
  stops: readonly Stage[];
  stop?: Stage;
  empty?: string;
  onPick: (stage: string) => void;
  onLeave: () => void;
};

export const StopPicker = ({
  about,
  stops,
  stop,
  empty = 'Reading the workflow...',
  onPick,
  onLeave,
}: StopPickerProps) => (
  <Picker
    title="Stops after"
    about={about}
    searchable={false}
    initial={stop?.id}
    empty={empty}
    onLeave={onLeave}
    items={stops.map(({ id, name }) => ({
      id,
      label: name,
      current: id === stop?.id,
      run: () => onPick(id),
    }))}
  />
);
