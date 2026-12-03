import { CALENDAR_COLORS, CALENDAR_ICONS } from '@visor/shared/calendar/calendar-sources';
import type {
  CalendarColor,
  CalendarInfo,
  CalendarStyle,
} from '@visor/shared/calendar/calendar-sources';
import { IconButton } from '@visor/ui/controls/controls';
import type { FC } from 'react';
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

// The radio groups need a value for the calendar's own pick, which the setting leaves unset.
const DEFAULT = 'default';

const colorName = (color: CalendarColor) => color.charAt(0).toUpperCase() + color.slice(1);

type CalendarStylePickerProps = {
  calendar: CalendarInfo;
  style?: CalendarStyle;
  onChange: (style: CalendarStyle) => void;
  disabled: boolean;
};

type ChoiceProps = CalendarStylePickerProps & { look: CalendarLook; picked: CalendarLook };

const ColorChoice: FC<ChoiceProps> = ({ calendar, style, onChange, disabled, look, picked }) => (
  <DialogTrigger>
    <IconButton
      label={`Color for ${calendar.name}: ${style?.color ? colorName(style.color) : 'Default'}`}
      className="calendar-style-trigger"
      isDisabled={disabled}
    >
      <span className="calendar-swatch" style={lookStyle(look)} aria-hidden="true" />
    </IconButton>
    <Popover className="popover" placement="bottom start">
      <Dialog className="calendar-style-dialog" aria-label={`Color for ${calendar.name}`}>
        <RadioGroup
          className="calendar-style-options"
          aria-label={`Color for ${calendar.name}`}
          value={style?.color ?? DEFAULT}
          onChange={(value) =>
            onChange({
              ...style,
              color: CALENDAR_COLORS.find((color) => color === value),
            })
          }
        >
          <RadioField value={DEFAULT} aria-label="Default">
            <RadioButton className="calendar-style-option">
              <span className="calendar-swatch" style={lookStyle(picked)} aria-hidden="true" />
            </RadioButton>
          </RadioField>
          {CALENDAR_COLORS.map((color) => (
            <RadioField value={color} aria-label={colorName(color)} key={color}>
              <RadioButton className="calendar-style-option">
                <span
                  className="calendar-swatch"
                  style={lookStyle({ ...look, color: colorValue(color) })}
                  aria-hidden="true"
                />
              </RadioButton>
            </RadioField>
          ))}
        </RadioGroup>
      </Dialog>
    </Popover>
  </DialogTrigger>
);

const IconChoice: FC<ChoiceProps> = ({ calendar, style, onChange, disabled, look, picked }) => (
  <DialogTrigger>
    <IconButton
      label={`Icon for ${calendar.name}: ${style?.icon ? CALENDAR_ICON_TABLE[style.icon].label : 'Default'}`}
      className="calendar-style-trigger"
      isDisabled={disabled}
    >
      <span className="calendar-style-icon" style={lookStyle(look)}>
        <CalendarItemIcon kind="home" icon={look.icon} size={18} />
      </span>
    </IconButton>
    <Popover className="popover" placement="bottom start">
      <Dialog className="calendar-style-dialog" aria-label={`Icon for ${calendar.name}`}>
        <RadioGroup
          className="calendar-style-options"
          aria-label={`Icon for ${calendar.name}`}
          value={style?.icon ?? DEFAULT}
          onChange={(value) =>
            onChange({ ...style, icon: CALENDAR_ICONS.find((icon) => icon === value) })
          }
        >
          <RadioField value={DEFAULT} aria-label="Default">
            <RadioButton className="calendar-style-option">
              <span className="calendar-style-icon" style={lookStyle(look)}>
                <CalendarItemIcon kind="home" icon={picked.icon} size={18} />
              </span>
            </RadioButton>
          </RadioField>
          {CALENDAR_ICONS.map((icon) => (
            <RadioField value={icon} aria-label={CALENDAR_ICON_TABLE[icon].label} key={icon}>
              <RadioButton className="calendar-style-option">
                <span className="calendar-style-icon" style={lookStyle(look)}>
                  <CalendarItemIcon kind="home" icon={icon} size={18} />
                </span>
              </RadioButton>
            </RadioField>
          ))}
        </RadioGroup>
      </Dialog>
    </Popover>
  </DialogTrigger>
);

export const CalendarStylePicker: FC<CalendarStylePickerProps> = (props) => {
  const { calendar, style } = props;
  const readable = useReadable();
  const look = calendarLook({ ...calendar, style }, readable);
  const picked = calendarLook({ ...calendar, style: undefined }, readable);

  return (
    <div className="calendar-style-picker">
      <ColorChoice {...props} look={look} picked={picked} />
      <IconChoice {...props} look={look} picked={picked} />
    </div>
  );
};
