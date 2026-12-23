import { Picker } from '@visor/cli-shared/popup/Picker';
import type { ModelOption, ThinkingLevel } from '@visor/shared/models/model-options';

type ThinkingPickerProps = {
  model: Pick<ModelOption, 'name' | 'thinkingLevels'>;
  level?: ThinkingLevel;
  onPick: (level: ThinkingLevel) => void;
  onLeave?: () => void;
};

export const ThinkingPicker = ({ model, level, onPick, onLeave }: ThinkingPickerProps) => (
  <Picker
    title="Thinking"
    about={model.name}
    searchable={false}
    items={model.thinkingLevels.map((each) => ({
      id: each,
      label: each,
      current: each === level,
      run: () => onPick(each),
    }))}
    initial={level}
    empty="This model has no thinking levels."
    onLeave={onLeave}
  />
);
