import type { ModelPickerPreferences } from '@visor/shared/models/model-preferences';
import { chooseThinkingLevel } from '@visor/shared/models/model-thinking';
import type { AgentSettings, ModelOption, ThinkingLevel } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import {
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  Switch,
} from 'react-aria-components';

import { type Unavailable, unavailableModel, useModelMarks } from '@/web/runs/model/availability';
import { ModelPicker } from '@/web/runs/model/ModelPicker';
import { ModelUnavailable } from '@/web/runs/model/ModelUnavailable';
import { useAvailableModelCatalog } from '@/web/runs/model/queries';

import './assets/voice-model.css';

type VoiceThinkingProps = {
  value: ThinkingLevel;
  levels: ThinkingLevel[];
  onChange: (level: ThinkingLevel) => void;
  disabled: boolean;
};

const VoiceThinking: FC<VoiceThinkingProps> = ({ value, levels, onChange, disabled }) => (
  <Select
    className="field"
    value={value}
    onChange={(key) => {
      const level = levels.find((option) => option === key);

      if (level) onChange(level);
    }}
    isDisabled={disabled}
    data-setting-field
  >
    <Label>Thinking</Label>
    <Button className="select-trigger">
      <SelectValue />
      <ChevronDown size={16} aria-hidden="true" />
    </Button>
    <Popover className="popover">
      <ListBox>
        {levels.map((level) => (
          <ListBoxItem key={level} id={level}>
            {level}
          </ListBoxItem>
        ))}
      </ListBox>
    </Popover>
  </Select>
);

type VoiceFastProps = {
  isSelected: boolean;
  onChange: (fast: boolean) => void;
  /** The chosen model, when it has no fast mode to switch on. */
  without?: string;
  disabled: boolean;
};

const VoiceFast: FC<VoiceFastProps> = ({ isSelected, onChange, without, disabled }) => (
  <Switch
    className="switch voice-fast"
    isSelected={isSelected && !without}
    onChange={onChange}
    isDisabled={disabled || Boolean(without)}
    data-setting-field
  >
    <span className="voice-fast-label" data-setting-label>
      <strong>Fast mode</strong>
      <span>
        {without
          ? `${without} has no fast mode.`
          : 'Answers sooner for about twice the usage, on models that have it.'}
      </span>
    </span>
    <span className="switch-track" aria-hidden="true" />
  </Switch>
);

/** What the model is for, and what the field says with a model chosen and without one. */
type ModelPurpose = {
  purpose: string;
  chosen: string;
  fallback: string;
  /** The picker's words with no model chosen. */
  placeholder?: string;
};

type VoiceModelPickerProps = ModelPurpose & {
  value: AgentSettings | null;
  /** The catalog's entry for the chosen model, when it still has one. */
  registered?: ModelOption;
  models: ModelOption[];
  hidden?: ModelOption[];
  preferences?: ModelPickerPreferences;
  unavailable?: Unavailable;
  marks?: ReturnType<typeof useModelMarks>;
  onChange: (model: AgentSettings | null) => void;
  disabled: boolean;
};

const VoiceModelPicker: FC<VoiceModelPickerProps> = ({
  value,
  registered,
  models,
  hidden,
  preferences,
  unavailable,
  marks,
  onChange,
  disabled,
  purpose,
  chosen,
  fallback,
  placeholder = 'Use default model',
}) => (
  <div className="voice-model-picker">
    <span className="voice-model-label" data-setting-label>
      Model
    </span>
    <ModelPicker
      context="defaults"
      unattended
      purpose={purpose}
      models={models}
      hidden={hidden}
      selected={
        registered ??
        (value ? { provider: value.provider, id: value.modelId, name: value.modelId } : undefined)
      }
      placeholder={placeholder}
      preferences={preferences}
      unavailable={unavailable}
      marks={marks}
      isDisabled={disabled}
      onChange={(model) =>
        onChange({
          provider: model.provider,
          modelId: model.id,
          thinkingLevel: chooseThinkingLevel(model.thinkingLevels, value?.thinkingLevel) ?? 'off',
        })
      }
      onClear={() => onChange(null)}
    />
    {value && unavailable ? (
      <ModelUnavailable
        model={{ ...value, name: registered?.name ?? value.modelId }}
        unavailable={unavailable}
        meanwhile="Until then, it runs on your default model."
      />
    ) : (
      (value ? chosen : fallback) && <p className="bot-muted">{value ? chosen : fallback}</p>
    )}
  </div>
);

type VoiceModelProps = ModelPurpose & {
  value: AgentSettings | null;
  /** Fast mode's switch, left out where there's nowhere to keep it. */
  fast?: boolean;
  onChange: (model: AgentSettings | null) => void;
  onFastChange?: (fast: boolean) => void;
  disabled: boolean;
};

/** A chat model, its thinking level and fast mode, for chats that start on their own. */
export const VoiceModel: FC<VoiceModelProps> = ({
  value,
  fast,
  onChange,
  onFastChange,
  disabled,
  ...purpose
}) => {
  const catalog = useAvailableModelCatalog();
  const marks = useModelMarks();
  const models = catalog.data?.models ?? [];
  const unavailable = unavailableModel(value ?? undefined, marks, catalog.data?.runnable);

  const hidden = catalog.data?.hidden;

  // The chosen model can be one the pickers leave out; it's still the one in use.
  const registered = value
    ? [...models, ...(hidden ?? [])].find(
        (model) => model.provider === value.provider && model.id === value.modelId,
      )
    : undefined;

  const levels = registered?.thinkingLevels ?? [];

  return (
    <div className="voice-model">
      <VoiceModelPicker
        value={value}
        registered={registered}
        models={models}
        hidden={hidden}
        preferences={catalog.data?.preferences}
        unavailable={unavailable}
        marks={marks}
        onChange={onChange}
        disabled={disabled || catalog.isPending || Boolean(catalog.error)}
        {...purpose}
      />
      {value && levels.length > 0 && (
        <VoiceThinking
          value={value.thinkingLevel}
          levels={levels}
          onChange={(thinkingLevel) => onChange({ ...value, thinkingLevel })}
          disabled={disabled}
        />
      )}
      {onFastChange && (
        <VoiceFast
          isSelected={fast ?? false}
          onChange={onFastChange}
          without={registered && !registered.fast ? registered.name : undefined}
          disabled={disabled}
        />
      )}
    </div>
  );
};
