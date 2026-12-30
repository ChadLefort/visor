import { CALENDAR_COLORS, CALENDAR_ICONS } from '@visor/shared/calendar/calendar-sources';
import type {
  CalendarColor,
  CalendarInfo,
  CalendarStyle,
} from '@visor/shared/calendar/calendar-sources';
import { IconButton } from '@visor/ui/controls/controls';
import type { FC, ReactNode } from 'react';
import {
  Dialog,
  DialogTrigger,
  Popover,
  RadioButton,
  RadioField,
  RadioGroup,
} from 'react-aria-components';

import {
  CALENDAR_ICON_TABLE,
  calendarLook,
  colorValue,
  lookStyle,
} from '~/web/calendar/calendar-style';
import type { CalendarLook } from '~/web/calendar/calendar-style';
import { CalendarItemIcon } from '~/web/calendar/CalendarItemIcon';
import { useReadable } from '~/web/calendar/useReadable';

const DEFAULT = 'default';

const colorName = (color: CalendarColor) => color.charAt(0).toUpperCase() + color.slice(1);

type CalendarStylePickerProps = {
  calendar: CalendarInfo;
  style?: CalendarStyle;
  onChange: (style: CalendarStyle) => void;
  disabled: boolean;
};

type StyleOption = { id: string; label: string; art: ReactNode };

type StyleChoiceProps = {
  label: string;
  trigger: ReactNode;
  options: readonly StyleOption[];
  value?: string;
  disabled: boolean;
  onPick: (value: string) => void;
};

const StyleChoice: FC<StyleChoiceProps> = ({
  label,
  trigger,
  options,
  value = DEFAULT,
  disabled,
  onPick,
}) => (
  <DialogTrigger>
    <IconButton
      label={`${label}: ${options.find(({ id }) => id === value)?.label}`}
      className="calendar-style-trigger"
      isDisabled={disabled}
    >
      {trigger}
    </IconButton>
    <Popover className="popover" placement="bottom start">
      <Dialog className="calendar-style-dialog" aria-label={label}>
        <RadioGroup
          className="calendar-style-options"
          aria-label={label}
          value={value}
          onChange={onPick}
        >
          {options.map((option) => (
            <RadioField value={option.id} aria-label={option.label} key={option.id}>
              <RadioButton className="calendar-style-option">{option.art}</RadioButton>
            </RadioField>
          ))}
        </RadioGroup>
      </Dialog>
    </Popover>
  </DialogTrigger>
);

export const CalendarStylePicker: FC<CalendarStylePickerProps> = ({
  calendar,
  style,
  onChange,
  disabled,
}) => {
  const readable = useReadable();
  const look = calendarLook({ ...calendar, style }, readable);
  const picked = calendarLook({ ...calendar, style: undefined }, readable);

  const swatch = (color: string) => (
    <span className="calendar-swatch" style={lookStyle({ ...look, color })} aria-hidden="true" />
  );

  const symbol = (icon: CalendarLook['icon']) => (
    <span className="calendar-style-icon" style={lookStyle(look)}>
      <CalendarItemIcon kind="home" icon={icon} size={18} />
    </span>
  );

  return (
    <div className="calendar-style-picker">
      <StyleChoice
        label={`Color for ${calendar.name}`}
        trigger={swatch(look.color)}
        options={[
          { id: DEFAULT, label: 'Default', art: swatch(picked.color) },
          ...CALENDAR_COLORS.map((color) => ({
            id: color,
            label: colorName(color),
            art: swatch(colorValue(color)),
          })),
        ]}
        value={style?.color}
        disabled={disabled}
        onPick={(value) =>
          onChange({ ...style, color: CALENDAR_COLORS.find((color) => color === value) })
        }
      />
      <StyleChoice
        label={`Icon for ${calendar.name}`}
        trigger={symbol(look.icon)}
        options={[
          { id: DEFAULT, label: 'Default', art: symbol(picked.icon) },
          ...CALENDAR_ICONS.map((icon) => ({
            id: icon,
            label: CALENDAR_ICON_TABLE[icon].label,
            art: symbol(icon),
          })),
        ]}
        value={style?.icon}
        disabled={disabled}
        onPick={(value) =>
          onChange({ ...style, icon: CALENDAR_ICONS.find((icon) => icon === value) })
        }
      />
    </div>
  );
};
