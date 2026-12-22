import { useHex } from '@visor/cli-shared/theme/colors';
import type { ModelOption } from '@visor/shared/models/model-options';
import {
  contextWindowLabel,
  favoriteKey,
  filterModels,
  modelSections,
} from '@visor/shared/models/model-picker';

import { modelMark } from '../composer/conversation-parts';
import { Picker } from './Picker';
import type { PickerItem } from './Picker';
import { useModelCatalog } from './useModelCatalog';

type ModelPickerProps = {
  about: string;
  catalog: string;
  used?: string;
  first?: PickerItem;
  onPick: (model: ModelOption) => void;
  onLeave?: () => void;
};

const ModelMark = ({ provider }: { provider: string }) => {
  const { text, color } = modelMark(useHex(), provider);

  return <span fg={color}>{text}</span>;
};

export const ModelPicker = ({ about, catalog, used, first, onPick, onLeave }: ModelPickerProps) => {
  const { data, error } = useModelCatalog(catalog);
  const favorites = data?.preferences?.favorites ?? [];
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
      run: () => onPick(model),
    })),
  );

  return (
    <Picker
      title="Model"
      about={about}
      items={first ? [first, ...items] : items}
      initial={used ?? first?.id}
      empty={error ? error.message : 'Reading the models...'}
      onLeave={onLeave}
    />
  );
};
