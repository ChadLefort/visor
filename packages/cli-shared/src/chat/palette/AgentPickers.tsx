import { useHex } from '@visor/cli-shared/theme/colors';
import type { AgentChoice } from '@visor/shared/chats/conversation';
import type { AgentSettings } from '@visor/shared/models/model-options';
import {
  contextWindowLabel,
  favoriteKey,
  filterModels,
  modelSections,
} from '@visor/shared/models/model-picker';
import { settingsForModel } from '@visor/shared/models/model-settings';

import { modelMark } from '../composer/conversation-parts';
import { useChat } from '../screen/store';
import { Picker } from './Picker';
import { useModelCatalog } from './useModelCatalog';

type AgentPickerProps = {
  current: AgentChoice;
  catalog: string;
  onChoose: (settings: AgentSettings) => void;
};

const ModelMark = ({ provider }: { provider: string }) => {
  const { text, color } = modelMark(useHex(), provider);

  return <span fg={color}>{text}</span>;
};

const ModelPicker = ({ current, catalog, onChoose }: AgentPickerProps) => {
  const { data, error } = useModelCatalog(catalog);

  const favorites = data?.preferences?.favorites ?? [];
  const used = favoriteKey(current.model);
  const sections = modelSections(filterModels(data?.models ?? [], favorites, ''), favorites);

  const items = sections.flatMap(({ title, models }) =>
    models.map((model) => ({
      id: favoriteKey(model),
      label: model.name,
      detail: [title !== model.provider && model.provider, contextWindowLabel(model.contextWindow)]
        .filter(Boolean)
        .join('  '),
      group: title,
      mark: <ModelMark provider={model.provider} />,
      current: favoriteKey(model) === used,
      also: `${model.id} ${model.provider}`,
      run: () => {
        const settings = settingsForModel(model, current.thinkingLevel);

        if (settings) onChoose({ ...settings, fast: current.fast && model.fast === true });
      },
    })),
  );

  return (
    <Picker
      title="Model"
      about="Applies to the next request"
      items={items}
      initial={used}
      empty={error ? error.message : 'Reading the models...'}
    />
  );
};

const ThinkingPicker = ({ current, onChoose }: AgentPickerProps) => {
  const { model, thinkingLevel, fast } = current;

  return (
    <Picker
      title="Thinking"
      about={model.name}
      searchable={false}
      items={model.thinkingLevels.map((level) => ({
        id: level,
        label: level,
        current: level === thinkingLevel,
        run: () =>
          onChoose({ provider: model.provider, modelId: model.id, thinkingLevel: level, fast }),
      }))}
      initial={thinkingLevel}
      empty="This model has no thinking levels."
    />
  );
};

export const AgentPickers = (props: AgentPickerProps) => {
  const overlay = useChat((state) => state.overlay);

  if (overlay === 'model') return <ModelPicker {...props} />;

  return overlay === 'thinking' ? <ThinkingPicker {...props} /> : null;
};
