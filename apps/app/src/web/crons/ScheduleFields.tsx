import { now, toCalendarDateTime } from '@internationalized/date';
import type { Time } from '@internationalized/date';
import {
  MAX_CRON_TIMES,
  MAX_INTERVAL_HOURS,
  MAX_INTERVAL_MINUTES,
  MAX_MONTH_DAY,
  MIN_INTERVAL_MINUTES,
} from '@visor/shared/crons/crons';
import { IconButton, Segment } from '@visor/ui/controls/controls';
import { DatePickerField } from '@visor/ui/forms/DatePickerField';
import { UnitNumberField } from '@visor/ui/forms/UnitNumberField';
import { Plus, X } from 'lucide-react';
import type { FC } from 'react';
import {
  Button,
  DateInput,
  DateSegment,
  Label,
  RadioGroup,
  TimeField,
} from 'react-aria-components';

import { DayPicker } from '~/web/shared/DayPicker';

import { timeRow } from './schedule-draft';
import type { ScheduleDraft, ScheduleKind } from './schedule-draft';

const KINDS: { id: ScheduleKind; label: string }[] = [
  { id: 'once', label: 'Once' },
  { id: 'weekly', label: 'Daily' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'interval', label: 'Interval' },
];

type DraftProps = {
  draft: ScheduleDraft;
  onChange: (draft: ScheduleDraft) => void;
  isDisabled: boolean;
};

type DateTimeFieldProps = DraftProps & { timeZone: string };

const DateTimeField: FC<DateTimeFieldProps> = ({ draft, onChange, isDisabled, timeZone }) => (
  <DatePickerField
    label="Date and time"
    value={draft.at}
    onChange={(at) => onChange({ ...draft, at })}
    granularity="minute"
    minValue={toCalendarDateTime(now(timeZone))}
    isDisabled={isDisabled}
    isRequired
  />
);

const TimesField: FC<DraftProps> = ({ draft, onChange, isDisabled }) => {
  const setTime = (key: string, time: Time | null) =>
    onChange({
      ...draft,
      times: draft.times.map((row) => (row.key === key ? { key, time } : row)),
    });

  return (
    <fieldset className="cron-times">
      <legend>{draft.times.length === 1 ? 'Time' : 'Times'}</legend>
      {draft.times.map(({ key, time }, index) => (
        <div className="cron-time" key={key}>
          <TimeField
            aria-label={`Time ${index + 1}`}
            value={time}
            onChange={(value) => setTime(key, value)}
            granularity="minute"
            isDisabled={isDisabled}
            isRequired
          >
            <DateInput className="date-input">
              {(segment) => <DateSegment className="date-segment" segment={segment} />}
            </DateInput>
          </TimeField>
          {draft.times.length > 1 && (
            <IconButton
              label={`Remove time ${index + 1}`}
              onPress={() =>
                onChange({ ...draft, times: draft.times.filter((row) => row.key !== key) })
              }
              isDisabled={isDisabled}
            >
              <X size={16} />
            </IconButton>
          )}
        </div>
      ))}
      {draft.times.length < MAX_CRON_TIMES && (
        <Button
          className="button button-quiet cron-add-time"
          onPress={() => onChange({ ...draft, times: [...draft.times, timeRow()] })}
          isDisabled={isDisabled}
        >
          <Plus size={16} />
          Add a time
        </Button>
      )}
    </fieldset>
  );
};

const DaysField: FC<DraftProps> = ({ draft, onChange, isDisabled }) => (
  <DayPicker
    days={draft.days}
    onChange={(days) => onChange({ ...draft, days })}
    isDisabled={isDisabled}
    isRequired
  />
);

const DayOfMonthField: FC<DraftProps> = ({ draft, onChange, isDisabled }) => (
  <UnitNumberField
    label="Day of the month"
    description={`Day ${MAX_MONTH_DAY} runs on the last day of shorter months.`}
    value={draft.day}
    onChange={(day) => onChange({ ...draft, day })}
    minValue={1}
    maxValue={MAX_MONTH_DAY}
    step={1}
    isDisabled={isDisabled}
    isRequired
    steppers
  />
);

const IntervalFields: FC<DraftProps> = ({ draft, onChange, isDisabled }) => (
  <div className="cron-interval">
    <UnitNumberField
      label="Every"
      value={draft.every}
      onChange={(every) => onChange({ ...draft, every })}
      minValue={draft.unit === 'minutes' ? MIN_INTERVAL_MINUTES : 1}
      maxValue={draft.unit === 'minutes' ? MAX_INTERVAL_MINUTES : MAX_INTERVAL_HOURS}
      step={1}
      isDisabled={isDisabled}
      isRequired
      steppers
    />
    <RadioGroup
      className="field"
      aria-label="Unit"
      value={draft.unit}
      onChange={(unit) => {
        if (unit === 'minutes' || unit === 'hours') onChange({ ...draft, unit });
      }}
      isDisabled={isDisabled}
    >
      <div className="segmented">
        <Segment value="minutes">Minutes</Segment>
        <Segment value="hours">Hours</Segment>
      </div>
    </RadioGroup>
  </div>
);

const KindFields: FC<DateTimeFieldProps> = (props) => {
  switch (props.draft.kind) {
    case 'once':
      return <DateTimeField {...props} />;
    case 'weekly':
      return (
        <>
          <DaysField {...props} />
          <TimesField {...props} />
        </>
      );
    case 'monthly':
      return (
        <>
          <DayOfMonthField {...props} />
          <TimesField {...props} />
        </>
      );
    case 'interval':
      return <IntervalFields {...props} />;
  }
};

export const ScheduleFields: FC<DateTimeFieldProps> = (props) => {
  const { draft, onChange, isDisabled, timeZone } = props;

  return (
    <div className="cron-schedule-fields">
      <RadioGroup
        className="field"
        value={draft.kind}
        onChange={(kind) => {
          const next = KINDS.find((item) => item.id === kind);

          if (next) onChange({ ...draft, kind: next.id });
        }}
        isDisabled={isDisabled}
      >
        <Label>Repeats</Label>
        <div className="segmented">
          {KINDS.map(({ id, label }) => (
            <Segment value={id} key={id}>
              {label}
            </Segment>
          ))}
        </div>
      </RadioGroup>
      <KindFields {...props} />
      {draft.kind !== 'interval' && (
        <p className="cron-zone">Times are in {timeZone.replaceAll('_', ' ')}.</p>
      )}
    </div>
  );
};
