import { Picker } from '@visor/cli-shared/popup/Picker';

type RunsInChoice = { id: string; label: string; description?: string };

type RuntimePickerProps<Choice extends RunsInChoice> = {
  about: string;
  choices: readonly Choice[];
  picked: Choice['id'];
  onPick: (choice: Choice) => void;
  onLeave: () => void;
};

export const RuntimePicker = <Choice extends RunsInChoice>({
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
