import { Picker } from '@visor/cli-shared/popup/Picker';
import type { ModelOption } from '@visor/shared/models/model-options';
import { contextWindowLabel, favoriteKey } from '@visor/shared/models/model-picker';

type DefaultModelProps = {
  models: readonly ModelOption[];
  chosen?: string;
  onPick: (model: ModelOption) => void;
};

export const DefaultModel = ({ models, chosen, onPick }: DefaultModelProps) => (
  <Picker
    title="Default model"
    about="New tasks start on it"
    initial={chosen}
    items={models.map((model) => ({
      id: favoriteKey(model),
      label: model.name,
      detail: contextWindowLabel(model.contextWindow),
      group: model.provider,
      current: favoriteKey(model) === chosen,
      run: () => onPick(model),
    }))}
    empty=""
  />
);
