import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { AgentChoice } from '@visor/shared/chats/conversation';
import { modelReference } from '@visor/shared/models/model-options';
import type { AgentSettings } from '@visor/shared/models/model-options';
import { settingsForModel } from '@visor/shared/models/model-settings';
import { usageAccountLabel } from '@visor/shared/models/provider-usage';

import { useChat } from '../screen/store';
import { Picker } from './Picker';
import { useModelCatalog } from './useModelCatalog';

type AgentPickerProps = {
  current: AgentChoice;
  catalog: string;
  onChoose: (settings: AgentSettings) => void;
};

const Current = ({ shown }: { shown: boolean }) => {
  const hex = useHex();

  return <span fg={hex.success}>{shown ? icons.checkmark : ' '}</span>;
};

const ModelPicker = ({ current, catalog, onChoose }: AgentPickerProps) => {
  const { data, error } = useModelCatalog(catalog);

  const favorites = new Set(data?.preferences?.favorites);
  const used = modelReference(current.model.provider, current.model.id);

  const items = (data?.models ?? []).map((model) => {
    const id = modelReference(model.provider, model.id);

    return {
      id,
      label: model.name,
      detail: usageAccountLabel(model.provider),
      group: favorites.has(id) ? 'Favorites' : 'Models',
      mark: <Current shown={id === used} />,
      also: model.id,
      run: () => {
        const settings = settingsForModel(model, current.thinkingLevel);

        if (settings) onChoose({ ...settings, fast: current.fast && model.fast === true });
      },
    };
  });

  return (
    <Picker
      title="Model"
      items={items.toSorted((a, b) => a.group.localeCompare(b.group))}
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
      items={model.thinkingLevels.map((level) => ({
        id: level,
        label: level,
        mark: <Current shown={level === thinkingLevel} />,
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
