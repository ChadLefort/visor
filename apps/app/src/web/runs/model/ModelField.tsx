import { unavailableModel } from '@visor/shared/models/model-availability';
import type { Unavailable } from '@visor/shared/models/model-availability';
import type { AgentSettings, ModelOption, ThinkingLevel } from '@visor/shared/models/model-options';
import type { ModelPickerPreferences } from '@visor/shared/models/model-preferences';
import { chooseThinkingLevel } from '@visor/shared/models/model-thinking';
import { CRON_THINKING_LEVEL } from '@visor/shared/workflow/orchestration';
import { Bone } from '@visor/ui/feedback/Skeleton';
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

import { useModelMarks } from './availability';
import { useCatalogModel } from './catalog-model';
import { ModelPicker } from './ModelPicker';
import { ModelUnavailable } from './ModelUnavailable';
import { offeredModels, refusedInVm } from './vm-models';
import '../assets/model-field.css';

type ModelThinkingProps = {
  value: ThinkingLevel;
  levels: ThinkingLevel[];
  onChange: (level: ThinkingLevel) => void;
  disabled: boolean;
};

const ModelThinking: FC<ModelThinkingProps> = ({ value, levels, onChange, disabled }) => (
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

const FastLabel: FC<{ without?: string }> = ({ without }) => (
  <span className="model-field-fast-label">
    <strong>Fast mode</strong>
    <span>
      {without
        ? `${without} has no fast mode.`
        : 'Answers sooner for about twice the usage, on models that have it.'}
    </span>
  </span>
);

type ModelFastProps = {
  isSelected: boolean;
  onChange: (fast: boolean) => void;
  /** The chosen model, when it has no fast mode to switch on. */
  without?: string;
  disabled: boolean;
};

const ModelFast: FC<ModelFastProps> = ({ isSelected, onChange, without, disabled }) => (
  <SwitchField
    isSelected={isSelected && !without}
    onChange={onChange}
    isDisabled={disabled || Boolean(without)}
  >
    <SwitchButton className="switch model-field-fast">
      <FastLabel without={without} />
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

type ModelFieldPickerProps = ModelPurpose & {
  value: AgentSettings | null;
  selected?: Pick<ModelOption, 'provider' | 'id' | 'name'>;
  models: ModelOption[];
  hidden?: ModelOption[];
  preferences?: ModelPickerPreferences;
  unavailable?: Unavailable;
  meanwhile?: string;
  marks?: ReturnType<typeof useModelMarks>;
  onChange: (model: AgentSettings | null) => void;
  disabled: boolean;
};

const ModelFieldPicker: FC<ModelFieldPickerProps> = ({
  value,
  selected,
  models,
  hidden,
  preferences,
  unavailable,
  meanwhile,
  marks,
  onChange,
  disabled,
  purpose,
  chosen,
  fallback,
  placeholder = 'Use default model',
}) => (
  <div className="model-field-picker">
    <span className="model-field-label">Model</span>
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
        meanwhile={meanwhile}
      />
    ) : (
      (value ? chosen : fallback) && <p className="model-field-note">{value ? chosen : fallback}</p>
    )}
  </div>
);

type ModelFieldProps = ModelPurpose & {
  value: AgentSettings | null;
  fast?: boolean;
  inVm?: boolean;
  onChange: (model: AgentSettings | null) => void;
  onFastChange?: (fast: boolean) => void;
  disabled: boolean;
};

export const ModelField: FC<ModelFieldProps> = ({
  value,
  fast,
  inVm = false,
  onChange,
  onFastChange,
  disabled,
  ...purpose
}) => {
  const { catalog, registered, selected } = useCatalogModel(value ?? undefined);
  const marks = useModelMarks();
  const refused = refusedInVm(value, inVm);
  const levels = registered?.thinkingLevels ?? [];

  return (
    <div className="model-field">
      <ModelFieldPicker
        value={value}
        selected={selected}
        {...offeredModels(catalog.data, inVm)}
        preferences={catalog.data?.preferences}
        unavailable={refused ?? unavailableModel(value ?? undefined, marks, catalog.data?.runnable)}
        meanwhile={refused ? undefined : 'Until then, it runs on your default model.'}
        marks={marks}
        onChange={onChange}
        disabled={disabled || catalog.isPending || Boolean(catalog.error)}
        {...purpose}
      />
      {value && levels.length > 0 && (
        <ModelThinking
          value={value.thinkingLevel}
          levels={levels}
          onChange={(thinkingLevel) => onChange({ ...value, thinkingLevel })}
          disabled={disabled}
        />
      )}
      {onFastChange && (
        <ModelFast
          isSelected={fast ?? false}
          onChange={onFastChange}
          without={registered && !registered.fast ? registered.name : undefined}
          disabled={disabled}
        />
      )}
    </div>
  );
};

export const ModelFieldSkeleton: FC<{ fast?: boolean }> = ({ fast }) => (
  <div className="model-field">
    <div className="model-field-picker">
      <span className="model-field-label">Model</span>
      <Bone height="var(--control-height)" className="bone-field" />
    </div>
    {fast && (
      <span className="switch model-field-fast">
        <FastLabel />
        <Bone width={36} height={20} />
      </span>
    )}
  </div>
);
