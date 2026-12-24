import { unavailableModel } from '@visor/shared/models/model-availability';
import { modelReference } from '@visor/shared/models/model-options';
import type { ModelOption, ThinkingLevel } from '@visor/shared/models/model-options';
import { MAX_MODEL_ID_LENGTH, MAX_PROVIDER_LENGTH } from '@visor/shared/models/model-preferences';
import { chooseThinkingLevel } from '@visor/shared/models/model-thinking';
import { errorText } from '@visor/ui/api';
import { Input } from '@visor/ui/controls/controls';
import { Bone } from '@visor/ui/feedback/Skeleton';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import {
  Button,
  FieldError,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  Text,
  TextField,
} from 'react-aria-components';

import { useModelMarks } from '~/web/runs/model/availability';
import { useCatalogModel } from '~/web/runs/model/catalog-model';
import { ModelPicker } from '~/web/runs/model/ModelPicker';
import { ModelUnavailable } from '~/web/runs/model/ModelUnavailable';
import type { useAvailableModelCatalog } from '~/web/runs/model/queries';

import { CacheSettings } from './CacheSettings';
import { optionalText } from './draft';
import type { SettingsGroupProps } from './draft';
import { PickerModels } from './PickerModels';
import { turnFailure, useSettingChanges } from './setting-changes';
import { SettingSwitch } from './SettingSwitch';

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
  const unlistedThinking = value.thinkingLevel && !levels.includes(value.thinkingLevel);

  const changeThinking = (key: string | number | null) => {
    const level: ThinkingLevel | undefined = levels.find((level) => level === key);

    if (key === 'pi' || level) onChange({ thinkingLevel: level });
  };

  return (
    <Select
      className="field settings-thinking"
      data-setting-id="thinkingLevel"
      value={value.thinkingLevel ?? 'pi'}
      onChange={changeThinking}
      isDisabled={disabled}
    >
      <Label>Thinking</Label>
      <Button className="select-trigger">
        {pending ? <Bone width="50%" /> : <SelectValue />}
        <ChevronDown size={16} aria-hidden="true" />
      </Button>
      <Popover className="popover">
        <ListBox>
          <ListBoxItem id="pi">Use default thinking</ListBoxItem>
          {levels.map((level) => (
            <ListBoxItem key={level} id={level}>
              {level}
            </ListBoxItem>
          ))}
          {unlistedThinking && (
            <ListBoxItem id={value.thinkingLevel} isDisabled>
              {value.thinkingLevel} {levels.length ? '(not supported)' : '(saved)'}
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
      <Text slot="description">
        {pending && <Bone width="60%" />}
        {!pending &&
          (levels.length
            ? 'Supported by the selected model.'
            : registered
              ? 'Thinking capabilities are unknown. Your saved preference is kept.'
              : 'Choose a listed model to see supported levels.')}
      </Text>
    </Select>
  );
};

const CustomModelIds: FC<SettingsGroupProps> = ({ value, onChange, disabled }) => (
  <details className="settings-model-custom">
    <summary className="disclosure-summary">Custom model IDs</summary>
    <div className="settings-fields">
      <TextField
        className="field"
        name="provider"
        data-setting-id="provider"
        value={value.provider ?? ''}
        onChange={(provider) => onChange({ provider: optionalText(provider) })}
        isDisabled={disabled}
        maxLength={MAX_PROVIDER_LENGTH}
      >
        <Label>Provider ID</Label>
        <Input />
        <FieldError />
      </TextField>
      <TextField
        className="field"
        name="model"
        data-setting-id="model"
        value={value.model ?? ''}
        onChange={(model) => onChange({ model: optionalText(model) })}
        isDisabled={disabled}
        maxLength={MAX_MODEL_ID_LENGTH}
      >
        <Label>Model ID</Label>
        <Input />
        <FieldError />
      </TextField>
    </div>
  </details>
);

const FastMode: FC<Pick<SettingsGroupProps, 'value' | 'disabled'>> = ({ value, disabled }) => {
  const changes = useSettingChanges();

  return (
    <SettingSwitch
      label="Fast mode"
      description="About twice the usage."
      settingId="fastMode"
      isSelected={value.fastMode === true}
      onChange={(fastMode) => changes.set('fastMode', fastMode, turnFailure(fastMode, 'fast mode'))}
      isDisabled={disabled}
    />
  );
};

const EarlySummaries: FC<Pick<SettingsGroupProps, 'value' | 'disabled'>> = ({
  value,
  disabled,
}) => {
  const changes = useSettingChanges();

  return (
    <SettingSwitch
      label="Summarize long chats early"
      description="Costs less on some models, since every reply rereads the whole chat. The full chat stays to scroll back through."
      settingId="summarizeEarly"
      isSelected={value.summarizeEarly !== false}
      onChange={(on) =>
        changes.set('summarizeEarly', on ? undefined : false, turnFailure(on, 'early summaries'))
      }
      isDisabled={disabled}
    />
  );
};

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
        <FastMode value={value} disabled={disabled} />
        <CacheSettings value={value} disabled={disabled} />
        <EarlySummaries value={value} disabled={disabled} />
        <CustomModelIds {...group} />
      </fieldset>
      <PickerModels />
    </>
  );
};
