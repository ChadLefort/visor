import type { ModelPickerPreferences } from '@visor/shared/models/model-preferences';
import { chooseThinkingLevel } from '@visor/shared/models/model-thinking';
import type { AgentSettings, ModelOption, ThinkingLevel } from '@visor/shared/types';
import { CRON_THINKING_LEVEL } from '@visor/shared/workflow/orchestration';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import {
  Button,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
  SwitchButton,
  SwitchField,
} from 'react-aria-components';

import { unavailableModel, useModelMarks } from '~/web/runs/model/availability';
import type { Unavailable } from '~/web/runs/model/availability';
import { useCatalogModel } from '~/web/runs/model/catalog-model';
import { ModelPicker } from '~/web/runs/model/ModelPicker';
import { ModelUnavailable } from '~/web/runs/model/ModelUnavailable';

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
  <SwitchField
    isSelected={isSelected && !without}
    onChange={onChange}
    isDisabled={disabled || Boolean(without)}
  >
    <SwitchButton className="switch voice-fast">
      <span className="voice-fast-label">
        <strong>Fast mode</strong>
        <span>
          {without
            ? `${without} has no fast mode.`
            : 'Answers sooner for about twice the usage, on models that have it.'}
        </span>
      </span>
      <span className="switch-track" aria-hidden="true" />
    </SwitchButton>
  </SwitchField>
);

type ModelPurpose = {
  purpose: string;
  chosen: string;
  fallback: string;
  placeholder?: string;
};

type VoiceModelPickerProps = ModelPurpose & {
  value: AgentSettings | null;
  selected?: Pick<ModelOption, 'provider' | 'id' | 'name'>;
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
  selected,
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
    <span className="voice-model-label">Model</span>
    <ModelPicker
      context="defaults"
      purpose={purpose}
      models={models}
      hidden={hidden}
      selected={selected}
      placeholder={placeholder}
      preferences={preferences}
      unavailable={unavailable}
      marks={marks}
      isDisabled={disabled}
      onChange={(model) =>
        onChange({
          provider: model.provider,
          modelId: model.id,
          thinkingLevel:
            chooseThinkingLevel(model.thinkingLevels, value?.thinkingLevel) ?? CRON_THINKING_LEVEL,
        })
      }
      onClear={() => onChange(null)}
    />
    {value && selected && unavailable ? (
      <ModelUnavailable
        model={{ ...value, name: selected.name }}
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
  fast?: boolean;
  onChange: (model: AgentSettings | null) => void;
  onFastChange?: (fast: boolean) => void;
  disabled: boolean;
};

export const VoiceModel: FC<VoiceModelProps> = ({
  value,
  fast,
  onChange,
  onFastChange,
  disabled,
  ...purpose
}) => {
  const { catalog, registered, selected } = useCatalogModel(value ?? undefined);
  const marks = useModelMarks();
  const unavailable = unavailableModel(value ?? undefined, marks, catalog.data?.runnable);
  const levels = registered?.thinkingLevels ?? [];

  return (
    <div className="voice-model">
      <VoiceModelPicker
        value={value}
        selected={selected}
        models={catalog.data?.models ?? []}
        hidden={catalog.data?.hidden}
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
