import type { ModelMark } from '@visor/shared/models/model-availability';
import type { ModelPickerPreferences } from '@visor/shared/models/model-preferences';
import type { ModelOption } from '@visor/shared/types';
import { ProviderIcon } from '@visor/ui/BrandIcons';
import { Button } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { ChevronDown, Cpu } from 'lucide-react';
import type * as React from 'react';
import { useId, useState } from 'react';
import { DialogTrigger } from 'react-aria-components';

import { useModelFavorites } from '@/web/runs/model/queries';

import type { Unavailable } from './availability';
import { useOfferModelPicker } from './model-picker-opener';
import { ModelPickerContent } from './ModelPickerContent';
import '../assets/model-picker.css';

type ModelPickerProps = {
  ticketKey?: string;
  models: ModelOption[];
  /** The models the owner left out of the pickers, so the selected one shows if it's among them. */
  hidden?: ModelOption[];
  selected?: Pick<ModelOption, 'provider' | 'id' | 'name'>;
  context?: 'conversation' | 'defaults';
  /** What a default is for, when it isn't new tasks. */
  purpose?: string;
  /** What it reads with no model selected, when that isn't Pi's default. */
  placeholder?: string;
  /** What the picker sets, when it isn't the conversation's model or a default, like a run's. */
  label?: string;
  onClear?: () => void;
  preferences?: ModelPickerPreferences;
  /** Why the selected model can't run, when it can't. */
  unavailable?: Unavailable;
  /** Models known not to run, which the list marks. */
  marks?: readonly ModelMark[];
  /** Registers with the enclosing composer's `ModelPickerOpener`; set false for side panels. */
  offer?: boolean;
  /** Replaces the Visor settings link in the footer, e.g. opening a terminal harness's `/model`. */
  footerAction?: { label: string; onPress: () => void };
  isDisabled: boolean;
  onChange: (model: ModelOption) => void;
};

export const ModelPicker: React.FC<ModelPickerProps> = ({
  ticketKey,
  models,
  hidden,
  selected,
  context = 'conversation',
  purpose,
  placeholder,
  label,
  onClear,
  preferences,
  unavailable,
  marks,
  offer = true,
  footerAction,
  isDisabled,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const favorites = useModelFavorites(ticketKey, preferences);

  useOfferModelPicker(() => {
    if (isDisabled) return false;

    setOpen(true);

    return true;
  }, offer);

  return (
    <div
      className={
        context === 'defaults'
          ? 'settings-model-picker'
          : 'runtime-segment runtime-select runtime-model'
      }
      title={
        label
          ? `${label}: ${selected?.name ?? placeholder ?? 'Default model'}`
          : context === 'defaults'
            ? `Default model ${purpose?.toLowerCase() ?? 'for new tasks'} after saving.`
            : `Model: ${selected?.name ?? placeholder ?? 'Default model'}. Applies to the next request; an in-flight request is not changed.`
      }
    >
      <DialogTrigger isOpen={open} onOpenChange={setOpen}>
        <ModelPickerTrigger
          selected={selected}
          context={context}
          label={label}
          placeholder={placeholder}
          unavailable={unavailable}
          isDisabled={isDisabled}
        />
        <ModelPickerPopover
          models={models}
          hidden={hidden}
          selected={selected}
          placeholder={placeholder}
          unavailable={unavailable}
          marks={marks}
          preferences={favorites.preferences}
          context={context}
          purpose={purpose}
          label={label}
          isDisabled={isDisabled}
          onFavoriteChange={favorites.star}
          onChange={onChange}
          onClear={onClear}
          footerAction={footerAction}
          onClose={() => setOpen(false)}
        />
      </DialogTrigger>
    </div>
  );
};

type ModelPickerTriggerProps = Pick<
  ModelPickerProps,
  'selected' | 'placeholder' | 'label' | 'unavailable' | 'isDisabled'
> & {
  context: NonNullable<ModelPickerProps['context']>;
};

const ModelPickerTrigger: React.FC<ModelPickerTriggerProps> = ({
  selected,
  context,
  placeholder,
  label,
  unavailable,
  isDisabled,
}) => {
  const name = selected?.name ?? placeholder ?? 'Use default model';
  const state = unavailable ? `, unavailable: ${unavailable.reason}` : '';

  const purpose =
    context === 'defaults'
      ? `Default model: ${name}`
      : `Model (applies to next request): ${selected?.name ?? placeholder ?? 'Default model'}`;

  return (
    <Button
      className={context === 'defaults' ? 'settings-model-trigger' : 'runtime-control'}
      aria-label={`${label ? `${label}: ${name}` : purpose}${state}`}
      data-unavailable={unavailable ? true : undefined}
      isDisabled={isDisabled}
    >
      {selected ? <ProviderIcon provider={selected.provider} /> : <Cpu size={17} />}
      <span>{name}</span>
      {unavailable && (
        <span className="badge badge-warning model-unavailable-tag" aria-hidden="true">
          Unavailable
        </span>
      )}
      <ChevronDown size={14} />
    </Button>
  );
};

type ModelPickerPopoverProps = Pick<
  ModelPickerProps,
  | 'models'
  | 'hidden'
  | 'selected'
  | 'placeholder'
  | 'unavailable'
  | 'marks'
  | 'preferences'
  | 'purpose'
  | 'label'
  | 'isDisabled'
  | 'onChange'
  | 'onClear'
  | 'footerAction'
> & {
  context: NonNullable<ModelPickerProps['context']>;
  onFavoriteChange: (model: ModelOption, favorite: boolean) => void;
  onClose: () => void;
};

const ModelPickerPopover: React.FC<ModelPickerPopoverProps> = ({
  models,
  hidden,
  selected,
  placeholder,
  unavailable,
  marks,
  preferences,
  context,
  purpose,
  label,
  isDisabled,
  onFavoriteChange,
  onChange,
  onClear,
  footerAction,
  onClose,
}) => {
  const isMobile = useIsMobile();
  const alertIds = { title: useId(), reason: useId() };

  return (
    <ResponsivePopover
      title={label ?? (context === 'defaults' ? 'Default model' : 'Model')}
      // Opened because the model can't run, it reads why first.
      describedBy={selected && unavailable ? `${alertIds.title} ${alertIds.reason}` : undefined}
      className="runtime-options model-picker-popover"
      dialogClassName="model-picker-dialog"
      placement={context === 'defaults' ? 'bottom start' : 'top start'}
      offset={7}
    >
      <ModelPickerContent
        models={models}
        hidden={hidden}
        selected={selected}
        unavailable={unavailable}
        alertIds={alertIds}
        marks={marks}
        clearLabel={placeholder}
        preferences={preferences}
        context={context}
        purpose={purpose}
        title={label}
        showHeading={!isMobile}
        footerAction={footerAction}
        onDismiss={onClose}
        onClear={
          onClear
            ? () => {
                onClear();
                onClose();
              }
            : undefined
        }
        onFavoriteChange={(model, value) => {
          if (preferences) onFavoriteChange(model, value);
        }}
        onSelect={(model) => {
          if (isDisabled || (context !== 'defaults' && model.thinkingLevels.length === 0)) return;

          onChange(model);
          onClose();
        }}
      />
    </ResponsivePopover>
  );
};
