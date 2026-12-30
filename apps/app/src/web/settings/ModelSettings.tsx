import { unavailableModel } from '@visor/shared/models/model-availability';
import { modelReference } from '@visor/shared/models/model-options';
import type { ModelOption } from '@visor/shared/models/model-options';
import { MAX_MODEL_ID_LENGTH, MAX_PROVIDER_LENGTH } from '@visor/shared/models/model-preferences';
import { chooseThinkingLevel } from '@visor/shared/models/model-thinking';
import { errorText } from '@visor/ui/api';
import { SelectField } from '@visor/ui/controls/SelectField';
import { Bone } from '@visor/ui/feedback/Skeleton';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { useModelMarks } from '~/web/runs/model/availability';
import { useCatalogModel } from '~/web/runs/model/catalog-model';
import { ModelPicker } from '~/web/runs/model/ModelPicker';
import { ModelUnavailable } from '~/web/runs/model/ModelUnavailable';
import type { useAvailableModelCatalog } from '~/web/runs/model/queries';

import { CacheSettings } from './CacheSettings';
import type { SettingsGroupProps } from './draft';
import { PickerModels } from './PickerModels';
import { SavedSwitch } from './SavedSwitch';
import { SettingText } from './SettingText';

const chosenModel = ({ provider, model }: SettingsGroupProps['value']) =>
  provider && model ? { provider, modelId: model } : undefined;

type DefaultModelProps = SettingsGroupProps & {
  catalog: ReturnType<typeof useAvailableModelCatalog>;
  selected?: Pick<ModelOption, 'provider' | 'id' | 'name'>;
};

const CatalogRetry: FC<Pick<DefaultModelProps, 'catalog'>> = ({ catalog }) => (
  <p className="settings-model-id" role="alert">
    Models unavailable.{' '}
    <Button
      onPress={() => {
        void catalog.refetch();
      }}
    >
      Retry
    </Button>
    <span className="sr-only">{errorText(catalog.error)}</span>
  </p>
);

const DefaultModel: FC<DefaultModelProps> = ({ value, onChange, disabled, catalog, selected }) => {
  const marks = useModelMarks();

  const chosen = chosenModel(value);
  const unavailable = unavailableModel(chosen, marks, catalog.data?.runnable);

  return (
    <div className="settings-model-default" data-setting-id="models.default">
      <span className="settings-model-label">Default model</span>
      <ModelPicker
        context="defaults"
        models={catalog.data?.models ?? []}
        hidden={catalog.data?.hidden}
        selected={selected}
        placeholder="Use default model"
        preferences={catalog.data?.preferences}
        unavailable={unavailable}
        marks={marks}
        isDisabled={disabled || catalog.isPending || !!catalog.error}
        onChange={(model) =>
          onChange({
            provider: model.provider,
            model: model.id,
            thinkingLevel:
              model.thinkingLevels.length && value.thinkingLevel
                ? chooseThinkingLevel(model.thinkingLevels, value.thinkingLevel)
                : value.thinkingLevel,
          })
        }
        onClear={() =>
          onChange({ provider: undefined, model: undefined, thinkingLevel: undefined })
        }
      />
      {selected && (
        <p className="settings-model-id">{modelReference(selected.provider, selected.id)}</p>
      )}
      {chosen && selected && unavailable && (
        <ModelUnavailable
          model={{ ...chosen, name: selected.name }}
          unavailable={unavailable}
          meanwhile="New chats can't start on it, and crons and the heartbeat can't fall back to it."
        />
      )}
      {catalog.error && <CatalogRetry catalog={catalog} />}
    </div>
  );
};

type ThinkingSelectProps = SettingsGroupProps & {
  registered?: ModelOption;
  pending?: boolean;
};

export const ThinkingSelect: FC<ThinkingSelectProps> = ({
  value,
  onChange,
  disabled,
  registered,
  pending = false,
}) => {
  const levels = registered?.thinkingLevels ?? [];

  const unlistedThinking =
    value.thinkingLevel && !levels.includes(value.thinkingLevel) ? value.thinkingLevel : undefined;

  return (
    <SelectField
      className="field settings-thinking"
      data-setting-id="thinkingLevel"
      label="Thinking"
      items={[
        { id: 'pi', name: 'Use default thinking' },
        ...levels.map((level) => ({ id: level, name: level })),
        ...(unlistedThinking
          ? [
              {
                id: unlistedThinking,
                name: `${unlistedThinking} ${levels.length ? '(not supported)' : '(saved)'}`,
                isDisabled: true,
              },
            ]
          : []),
      ]}
      value={value.thinkingLevel ?? 'pi'}
      onChange={(level) => onChange({ thinkingLevel: level === 'pi' ? undefined : level })}
      isDisabled={disabled}
      loading={pending}
      description={
        pending ? (
          <Bone width="60%" />
        ) : levels.length ? (
          'Supported by the selected model.'
        ) : registered ? (
          'Thinking capabilities are unknown. Your saved preference is kept.'
        ) : (
          'Choose a listed model to see supported levels.'
        )
      }
    />
  );
};

const CustomModelIds: FC<SettingsGroupProps> = (group) => (
  <details className="settings-model-custom">
    <summary className="disclosure-summary">Custom model IDs</summary>
    <div className="settings-fields">
      <SettingText {...group} name="provider" label="Provider ID" maxLength={MAX_PROVIDER_LENGTH} />
      <SettingText {...group} name="model" label="Model ID" maxLength={MAX_MODEL_ID_LENGTH} />
    </div>
  </details>
);

export const ModelSettings: FC<SettingsGroupProps> = ({ value, onChange, disabled }) => {
  const { catalog, registered, selected } = useCatalogModel(chosenModel(value));

  const group = { value, onChange, disabled };

  return (
    <>
      <fieldset className="settings-section">
        <legend>Models</legend>
        <p className="settings-section-description">For new tasks and chats.</p>
        <div className="settings-model-controls">
          <DefaultModel {...group} catalog={catalog} selected={selected} />
          <ThinkingSelect {...group} registered={registered} pending={catalog.isPending} />
        </div>
        <SavedSwitch
          value={value}
          disabled={disabled}
          name="fastMode"
          label="Fast mode"
          what="fast mode"
          description="About twice the usage."
        />
        <CacheSettings value={value} disabled={disabled} />
        <SavedSwitch
          value={value}
          disabled={disabled}
          name="summarizeEarly"
          label="Summarize long chats early"
          what="early summaries"
          description="Costs less on some models, since every reply rereads the whole chat. The full chat stays to scroll back through."
          onByDefault
        />
        <CustomModelIds {...group} />
      </fieldset>
      <PickerModels />
    </>
  );
};
