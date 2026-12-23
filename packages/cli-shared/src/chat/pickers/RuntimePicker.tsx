import { Picker } from '@visor/cli-shared/popup/Picker';
import type { RuntimeWords } from '@visor/shared/chats/workspace-runtimes';

type RuntimePickerProps<Choice extends RuntimeWords & { id: string }> = {
  about: string;
  choices: readonly Choice[];
  picked: Choice['id'];
  onPick: (choice: Choice) => void;
  onLeave: () => void;
};

export const RuntimePicker = <Choice extends RuntimeWords & { id: string }>({
  about,
  choices,
  picked,
  onPick,
  onLeave,
}: RuntimePickerProps<Choice>) => (
  <Picker
    title="Runs in"
    about={about}
    searchable={false}
    initial={picked}
    empty=""
    onLeave={onLeave}
    items={choices.map((choice) => ({
      id: choice.id,
      label: choice.label,
      detail: choice.description,
      current: choice.id === picked,
      run: () => onPick(choice),
    }))}
  />
);
