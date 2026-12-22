import { START_RUNTIME_WORDS } from '@visor/shared/chats/workspace-runtimes';
import type { StartRuntime } from '@visor/shared/chats/workspace-runtimes';

import { Picker } from './Picker';

type RuntimePickerProps<Runtime extends StartRuntime> = {
  about: string;
  runtimes: readonly Runtime[];
  runtime: Runtime;
  onPick: (runtime: Runtime) => void;
  onLeave: () => void;
};

export const RuntimePicker = <Runtime extends StartRuntime>({
  about,
  runtimes,
  runtime,
  onPick,
  onLeave,
}: RuntimePickerProps<Runtime>) => (
  <Picker
    title="Workspace runtime"
    about={about}
    searchable={false}
    initial={runtime}
    empty=""
    onLeave={onLeave}
    items={runtimes.map((id) => ({
      id,
      label: START_RUNTIME_WORDS[id].label,
      detail: START_RUNTIME_WORDS[id].description,
      current: id === runtime,
      run: () => onPick(id),
    }))}
  />
);
