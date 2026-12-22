import type { ModelChoice, ModelOption } from '@visor/shared/models/model-options';
import { modelReference } from '@visor/shared/models/model-options';
import { settingsForModel } from '@visor/shared/models/model-settings';
import { SPLIT_THINKING_LEVEL } from '@visor/shared/workflow/orchestration';

import { useModelCatalog } from '../backend/useModelCatalog';
import { ModelPicker } from './ModelPicker';
import { ThinkingPicker } from './ThinkingPicker';

type ModelChoicePickerProps = {
  field: 'model' | 'thinking';
  about: string;
  catalog: string;
  choice?: ModelChoice;
  unset: string;
  fallback?: ModelChoice;
  onChange: (choice?: ModelChoice) => void;
  onLeave: () => void;
};

const settingsOf = (model: ModelOption, level = SPLIT_THINKING_LEVEL) => {
  const settings = settingsForModel(model, level);

  return settings ? { ...settings } : { provider: model.provider, modelId: model.id };
};

export const ModelChoicePicker = ({
  field,
  about,
  catalog,
  choice,
  unset,
  fallback,
  onChange,
  onLeave,
}: ModelChoicePickerProps) => {
  const { data } = useModelCatalog(catalog);
  const used = choice ?? fallback;

  const model = data?.models.find(
    ({ provider, id }) => provider === used?.provider && id === used.modelId,
  );

  if (field === 'thinking') {
    return (
      <ThinkingPicker
        model={model ?? { name: about, thinkingLevels: [] }}
        level={used?.thinkingLevel}
        onPick={(level) => model && onChange(settingsOf(model, level))}
        onLeave={onLeave}
      />
    );
  }

  return (
    <ModelPicker
      about={about}
      catalog={catalog}
      used={choice && modelReference(choice.provider, choice.modelId)}
      first={{ id: 'unset', label: unset, current: !choice, run: () => onChange() }}
      onPick={(next) => onChange(settingsOf(next, choice?.thinkingLevel))}
      onLeave={onLeave}
    />
  );
};
