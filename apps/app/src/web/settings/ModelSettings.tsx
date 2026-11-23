import { chooseThinkingLevel } from '@visor/shared/models/model-thinking';
import { type ModelOption, modelReference, type ThinkingLevel } from '@visor/shared/types';
import { errorText } from '@visor/ui/api';
import { Button, Input } from '@visor/ui/controls';
import { Bone } from '@visor/ui/Skeleton';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import {
  FieldError,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  Switch,
  Text,
  TextField,
} from 'react-aria-components';

import { unavailableModel, useModelMarks } from '@/web/runs/model/availability';
import { ModelPicker } from '@/web/runs/model/ModelPicker';
import { ModelUnavailable } from '@/web/runs/model/ModelUnavailable';
import { useAvailableModelCatalog } from '@/web/runs/model/queries';

import { CacheSettings } from './CacheSettings';
import { optionalText, type SettingsGroupProps } from './draft';
import { PickerModels } from './PickerModels';
import { turnFailure, useSettingChanges } from './setting-changes';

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

  const chosen =
    value.provider && value.model ? { provider: value.provider, modelId: value.model } : undefined;

  const unavailable = unavailableModel(chosen, marks, catalog.data?.runnable);

  return (
    <div className="settings-model-default" data-setting-id="models.default">
      <span className="settings-model-label" data-setting-label>
        Default model
      </span>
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
  /** While the models load, when the level and what it says about it are bones. */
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
      selectedKey={value.thinkingLevel ?? 'pi'}
      onSelectionChange={changeThinking}
      isDisabled={disabled}
      data-setting-field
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
        maxLength={100}
        data-setting-field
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
        maxLength={200}
        data-setting-field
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
    <Switch
      className="switch"
      name="fastMode"
      data-setting-id="fastMode"
      isSelected={value.fastMode === true}
      onChange={(fastMode) => changes.set('fastMode', fastMode, turnFailure(fastMode, 'fast mode'))}
      isDisabled={disabled}
      data-setting-field
    >
      <span className="settings-switch-label" data-setting-label>
        <strong>Fast mode</strong>
        <span>Faster answers for about twice the usage, on models that have it.</span>
      </span>
      <span className="switch-track" aria-hidden="true" />
    </Switch>
  );
};

export const ModelSettings: FC<SettingsGroupProps> = ({ value, onChange, disabled }) => {
  const catalog = useAvailableModelCatalog();

  // The default can be a model the pickers leave out; it's still the one in use.
  const registered = [...(catalog.data?.models ?? []), ...(catalog.data?.hidden ?? [])].find(
    (model) => model.provider === value.provider && model.id === value.model,
  );

  const selected =
    registered ??
    (value.provider || value.model
      ? {
          provider: value.provider ?? '',
          id: value.model ?? '',
          name: `${value.provider ?? 'Unspecified provider'}/${value.model ?? 'Unspecified model'}`,
        }
      : undefined);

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
        <CustomModelIds {...group} />
      </fieldset>
      <PickerModels />
    </>
  );
};
