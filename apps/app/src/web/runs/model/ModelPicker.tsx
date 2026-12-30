import type { ModelMark, Unavailable } from '@visor/shared/models/model-availability';
import type { ModelOption } from '@visor/shared/models/model-options';
import type { ModelPickerPreferences } from '@visor/shared/models/model-preferences';
import { ProviderIcon } from '@visor/ui/marks/BrandIcons';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { ChevronDown, Cpu } from 'lucide-react';
import type * as React from 'react';
import { useId, useState } from 'react';
import { Button, DialogTrigger } from 'react-aria-components';

import { useModelFavorites } from '~/web/runs/model/queries';

import { useOfferModelPicker } from './model-picker-opener';
import { ModelPickerContent } from './ModelPickerContent';
import '../assets/model-picker.css';

type ModelPickerProps = {
  ticketKey?: string;
  models: ModelOption[];
  hidden?: ModelOption[];
  selected?: Pick<ModelOption, 'provider' | 'id' | 'name'>;
  context?: 'conversation' | 'defaults';
  purpose?: string;
  placeholder?: string;
  label?: string;
  onClear?: () => void;
  preferences?: ModelPickerPreferences;
  unavailable?: Unavailable;
  marks?: readonly ModelMark[];
  footerAction?: { label: string; onPress: () => void };
  isDisabled: boolean;
  onChange: (model: ModelOption) => void;
};

export const ModelPicker: React.FC<ModelPickerProps> = ({
  ticketKey,
  context = 'conversation',
  ...props
}) => {
  const { selected, purpose, placeholder, label, isDisabled } = props;
  const [open, setOpen] = useState(false);
  const favorites = useModelFavorites(ticketKey, props.preferences);

  useOfferModelPicker(() => {
    if (isDisabled) return false;

    setOpen(true);

    return true;
  });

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
        <ModelPickerTrigger {...props} context={context} />
        <ModelPickerPopover
          {...props}
          context={context}
          preferences={favorites.preferences}
          onFavoriteChange={favorites.star}
          onClose={() => setOpen(false)}
        />
      </DialogTrigger>
    </div>
  );
};

type PickerPartProps = Omit<ModelPickerProps, 'ticketKey' | 'context'> & {
  context: NonNullable<ModelPickerProps['context']>;
};

const ModelPickerTrigger: React.FC<PickerPartProps> = ({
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

type ModelPickerPopoverProps = PickerPartProps & {
  onFavoriteChange: (model: ModelOption, favorite: boolean) => void;
  onClose: () => void;
};

const ModelPickerPopover: React.FC<ModelPickerPopoverProps> = ({
  placeholder,
  label,
  isDisabled,
  onFavoriteChange,
  onChange,
  onClear,
  onClose,
  ...props
}) => {
  const { selected, unavailable, preferences, context } = props;
  const isMobile = useIsMobile();
  const alertIds = { title: useId(), reason: useId() };

  return (
    <ResponsivePopover
      title={label ?? (context === 'defaults' ? 'Default model' : 'Model')}
      describedBy={selected && unavailable ? `${alertIds.title} ${alertIds.reason}` : undefined}
      className="runtime-options model-picker-popover"
      dialogClassName="model-picker-dialog"
      placement={context === 'defaults' ? 'bottom start' : 'top start'}
      offset={7}
    >
      <ModelPickerContent
        {...props}
        alertIds={alertIds}
        clearLabel={placeholder}
        title={label}
        showHeading={!isMobile}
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
          if (isDisabled) return;

          onChange(model);
          onClose();
        }}
      />
    </ResponsivePopover>
  );
};
