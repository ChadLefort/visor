import type { CalendarInfo } from '@visor/shared/calendar/calendar-sources';
import { PropertyChip } from '@visor/ui/controls/PropertyChip';
import { GoogleIcon } from '@visor/ui/marks/BrandIcons';
import { CalendarDays } from 'lucide-react';
import type { FC } from 'react';
import { Label, RadioButton, RadioField, RadioGroup } from 'react-aria-components';

type CalendarIconProps = { source: CalendarInfo['source'] };

const CalendarIcon: FC<CalendarIconProps> = ({ source }) =>
  source === 'google' ? (
    <GoogleIcon size={15} aria-hidden />
  ) : (
    <CalendarDays size={15} aria-hidden="true" />
  );

type CalendarChipProps = {
  value: string;
  calendars: CalendarInfo[];
  onChange: (key: string) => void;
  isDisabled?: boolean;
};

export const CalendarChip: FC<CalendarChipProps> = ({ value, calendars, onChange, isDisabled }) => {
  const chosen = calendars.find((calendar) => calendar.key === value) ?? calendars[0];

  return (
    <PropertyChip
      label="Calendar"
      value={chosen?.name ?? 'Visor'}
      icon={<CalendarIcon source={chosen?.source ?? 'pi'} />}
      isDisabled={isDisabled}
    >
      <RadioGroup
        className="reminder-choices"
        value={chosen?.key ?? 'pi'}
        isDisabled={isDisabled}
        onChange={onChange}
      >
        <Label className="sr-only">Calendar</Label>
        {calendars.map((calendar) => (
          <RadioField key={calendar.key} value={calendar.key}>
            <RadioButton className="radio-row">
              <span className="radio-indicator" aria-hidden="true" />
              <CalendarIcon source={calendar.source} />
              {calendar.name}
            </RadioButton>
          </RadioField>
        ))}
      </RadioGroup>
    </PropertyChip>
  );
};
