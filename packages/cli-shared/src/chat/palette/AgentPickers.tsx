import type { AgentChoice } from '@visor/shared/chats/conversation';
import type { AgentSettings } from '@visor/shared/models/model-options';
import { favoriteKey } from '@visor/shared/models/model-picker';
import { settingsForModel } from '@visor/shared/models/model-settings';

import { useChat } from '../screen/store';
import { ModelPicker } from './ModelPicker';
import { ThinkingPicker } from './ThinkingPicker';

type AgentPickersProps = {
  current: AgentChoice;
  catalog: string;
  onChoose: (settings: AgentSettings) => void;
};

export const AgentPickers = ({ current, catalog, onChoose }: AgentPickersProps) => {
  const overlay = useChat((state) => state.overlay);
  const { model, thinkingLevel, fast } = current;

  if (overlay === 'model') {
    return (
      <ModelPicker
        about="Applies to the next request"
        catalog={catalog}
        used={favoriteKey(model)}
        onPick={(next) => {
          const settings = settingsForModel(next, thinkingLevel);

          if (settings) onChoose({ ...settings, fast: fast && next.fast === true });
        }}
      />
    );
  }

  return overlay === 'thinking' ? (
    <ThinkingPicker
      model={model}
      level={thinkingLevel}
      onPick={(level) =>
        onChoose({ provider: model.provider, modelId: model.id, thinkingLevel: level, fast })
      }
    />
  ) : null;
};
