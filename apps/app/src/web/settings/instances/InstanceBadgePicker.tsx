import {
  INSTANCE_COLORS,
  INSTANCE_ICONS,
  instanceColor,
  InstanceIconSchema,
} from '@visor/shared/link/instances';
import type { InstanceColor, InstanceIcon } from '@visor/shared/link/instances';
import { Input } from '@visor/ui/controls/controls';
import { INSTANCE_ICON_LABELS } from '@visor/ui/marks/instance-icons';
import { InstanceBadge } from '@visor/ui/marks/InstanceBadge';
import { ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import {
  Button,
  ColorField,
  ColorPicker,
  ColorSwatch,
  ColorSwatchPicker,
  ColorSwatchPickerItem,
  Dialog,
  DialogTrigger,
  Label,
  Popover,
  RadioButton,
  RadioField,
  RadioGroup,
} from 'react-aria-components';
import * as z from 'zod/mini';

import { ColorChannels } from '../color/ColorChannels';

type InstanceBadgePickerProps = {
  name: string;
  color?: InstanceColor;
  icon?: InstanceIcon;
  onColorChange: (color: InstanceColor) => void;
  onIconChange: (icon?: InstanceIcon) => void;
  disabled: boolean;
};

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
    <RadioField value={LETTER} aria-label="Letter">
      <RadioButton className="settings-icon-option">
        <InstanceBadge name={name || '?'} color={color} />
      </RadioButton>
    </RadioField>
    {INSTANCE_ICONS.map((option) => (
      <RadioField value={option} aria-label={INSTANCE_ICON_LABELS[option]} key={option}>
        <RadioButton className="settings-icon-option">
          <InstanceBadge name={name} color={color} icon={option} />
        </RadioButton>
      </RadioField>
    ))}
  </RadioGroup>
);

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
