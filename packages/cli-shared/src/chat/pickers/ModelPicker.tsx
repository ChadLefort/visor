import { useApp } from '@visor/cli-shared/app/context';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { usePopupHost } from '@visor/cli-shared/popup/host';
import { Picker } from '@visor/cli-shared/popup/Picker';
import type { PickerItem } from '@visor/cli-shared/popup/Picker';
import { useHex } from '@visor/cli-shared/theme/colors';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { markFor, signedOut } from '@visor/shared/models/model-availability';
import type { ModelOption } from '@visor/shared/models/model-options';
import {
  contextWindowLabel,
  favoriteKey,
  filterModels,
  modelSections,
} from '@visor/shared/models/model-picker';
import * as z from 'zod/mini';

import { useDashboardPart } from '../backend/live';
import { useModelCatalog } from '../backend/useModelCatalog';
import { modelMark } from '../status-line/conversation-parts';
import { LoginPicker } from './LoginPicker';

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

const useRefusals = () => {
  const { chats } = useApp();
  const run = useRun();
  const marks = useDashboardPart(({ modelAvailability }) => modelAvailability?.marks);

  const refusal = ({ provider, id }: ModelOption) => {
    const mark = markFor(marks, { provider, modelId: id });

    return mark?.kind === 'refused' ? mark.reason : undefined;
  };

  const retry = ({ provider, id }: ModelOption, then: () => void) =>
    run(async () => {
      await chats.post(API_PATHS.retryModel, { provider, modelId: id }, z.unknown());
      then();
    });

  return { refusal, retry };
};

export const ModelPicker = ({ about, catalog, used, first, onPick, onLeave }: ModelPickerProps) => {
  const { data, error } = useModelCatalog(catalog);
  const { refusal, retry } = useRefusals();
  const { close } = usePopupHost();

  if (signedOut(data)) return <LoginPicker onLeave={onLeave ?? close} />;

  const favorites = data?.preferences?.favorites ?? [];
  const sections = modelSections(filterModels(data?.models ?? [], favorites, ''), favorites);

  const items = sections.flatMap(({ title, models }) =>
    models.map((model) => {
      const refused = refusal(model);

      return {
        id: favoriteKey(model),
        label: model.name,
        detail: [
          title !== model.provider && model.provider,
          refused ? 'Unavailable' : contextWindowLabel(model.contextWindow),
        ]
          .filter(Boolean)
          .join('  '),
        group: title,
        mark: <ModelMark provider={model.provider} />,
        current: favoriteKey(model) === used,
        also: `${model.id} ${model.provider}`,
        run: () => (refused ? retry(model, () => onPick(model)) : onPick(model)),
      };
    }),
  );

  return (
    <Picker
      title="Model"
      about={about}
      items={first ? [first, ...items] : items}
      initial={used ?? first?.id}
      empty={error?.message ?? (data ? 'No models are listed.' : 'Reading the models...')}
      onLeave={onLeave}
    />
  );
};
