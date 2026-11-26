import {
  INSTANCE_COLORS,
  INSTANCE_ICONS,
  type InstanceColor,
  instanceColor,
  type InstanceIcon,
  InstanceIconSchema,
} from '@visor/shared/instances';
import { Button, Input } from '@visor/ui/controls';
import { INSTANCE_ICON_LABELS } from '@visor/ui/instance-icons';
import { InstanceBadge } from '@visor/ui/InstanceBadge';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import {
  ColorField,
  ColorPicker,
  ColorSwatch,
  ColorSwatchPicker,
  ColorSwatchPickerItem,
  Dialog,
  DialogTrigger,
  Label,
  Popover,
  Radio,
  RadioGroup,
} from 'react-aria-components';
import * as z from 'zod/mini';

import { ColorChannels } from '../color/ColorChannels';

type InstanceBadgePickerProps = {
  /** Whose badge it is; it also picks the default color and letter while none is chosen. */
  name: string;
  color?: InstanceColor;
  icon?: InstanceIcon;
  onColorChange: (color: InstanceColor) => void;
  onIconChange: (icon?: InstanceIcon) => void;
  disabled: boolean;
};

// The radio group needs a value for the letter, which the setting leaves unset.
const LETTER = 'letter';

type BadgeButtonProps = {
  name: string;
  color: InstanceColor;
  icon?: InstanceIcon;
  disabled: boolean;
};

const BadgeButton: FC<BadgeButtonProps> = ({ name, color, icon, disabled }) => (
  <Button
    className="select-trigger"
    aria-label={`Badge for ${name || 'this instance'}: ${icon ? INSTANCE_ICON_LABELS[icon] : 'Letter'}, ${color}`}
    isDisabled={disabled}
  >
    <InstanceBadge name={name || '?'} color={color} icon={icon} />
    <span className="settings-color-value">{icon ? INSTANCE_ICON_LABELS[icon] : 'Letter'}</span>
    <ChevronDown size={16} aria-hidden="true" />
  </Button>
);

type IconOptionsProps = {
  name: string;
  color: InstanceColor;
  icon?: InstanceIcon;
  onChange: (icon?: InstanceIcon) => void;
};

const IconOptions: FC<IconOptionsProps> = ({ name, color, icon, onChange }) => (
  <RadioGroup
    className="settings-icon-options"
    aria-label="Badge icon"
    value={icon ?? LETTER}
    onChange={(choice) => onChange(z.validate(InstanceIconSchema, choice) ? choice : undefined)}
  >
    <Radio className="settings-icon-option" value={LETTER} aria-label="Letter">
      <InstanceBadge name={name || '?'} color={color} />
    </Radio>
    {INSTANCE_ICONS.map((option) => (
      <Radio
        className="settings-icon-option"
        value={option}
        aria-label={INSTANCE_ICON_LABELS[option]}
        key={option}
      >
        <InstanceBadge name={name} color={color} icon={option} />
      </Radio>
    ))}
  </RadioGroup>
);

// These read and write the color through the surrounding ColorPicker.
const ColorControls: FC = () => (
  <>
    <ColorSwatchPicker className="settings-color-presets" aria-label="Theme colors">
      {INSTANCE_COLORS.map((preset) => (
        <ColorSwatchPickerItem key={preset} color={preset} className="settings-color-preset">
          <ColorSwatch className="settings-color-swatch" />
        </ColorSwatchPickerItem>
      ))}
    </ColorSwatchPicker>
    <ColorChannels />
    <ColorField className="field field-mono" data-setting-field>
      <Label>Hex</Label>
      <Input noPasswordManager />
    </ColorField>
  </>
);

export const InstanceBadgePicker: FC<InstanceBadgePickerProps> = ({
  name,
  color,
  icon,
  onColorChange,
  onIconChange,
  disabled,
}) => {
  const current = instanceColor({ name, color });
  const whose = name || 'this instance';

  return (
    <div className="field settings-instance-color" data-setting-field>
      <span className="react-aria-Label" aria-hidden="true">
        Badge
      </span>
      <ColorPicker
        value={current}
        onChange={(next) => onColorChange(next.toString('hex').toLowerCase())}
      >
        <DialogTrigger>
          <BadgeButton name={name} color={current} icon={icon} disabled={disabled} />
          <Popover className="popover settings-color-popover" placement="bottom end">
            <Dialog className="settings-color-dialog" aria-label={`Badge for ${whose}`}>
              <IconOptions name={name} color={current} icon={icon} onChange={onIconChange} />
              <ColorControls />
            </Dialog>
          </Popover>
        </DialogTrigger>
      </ColorPicker>
    </div>
  );
};
