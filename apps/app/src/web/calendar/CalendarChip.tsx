import type { CalendarInfo } from '@visor/shared/calendar-sources';
import { GoogleIcon } from '@visor/ui/BrandIcons';
import { PropertyChip } from '@visor/ui/PropertyChip';
import { CalendarDays } from 'lucide-react';
import type { FC } from 'react';
import { Label, Radio, RadioGroup } from 'react-aria-components';

type CalendarIconProps = { source: CalendarInfo['source'] };

const CalendarIcon: FC<CalendarIconProps> = ({ source }) =>
  source === 'google' ? (
    <GoogleIcon size={15} aria-hidden />
  ) : (
    <CalendarDays size={15} aria-hidden="true" />
  );

type CalendarChipProps = {
  /** The chosen calendar's key: `pi`, or a writable Google calendar's. */
  value: string;
  /** Visor's own calendar and the Google calendars the agent may add to. */
  calendars: CalendarInfo[];
  onChange: (key: string) => void;
  isDisabled?: boolean;
};

/** Which calendar a new event goes to: Visor's own, or one of the agent's writable Google ones. */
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
          <Radio key={calendar.key} className="radio-row" value={calendar.key}>
            <span className="radio-indicator" aria-hidden="true" />
            <CalendarIcon source={calendar.source} />
            {calendar.name}
          </Radio>
        ))}
      </RadioGroup>
    </PropertyChip>
  );
};
