import type { CalendarIcon, CalendarInfo } from '@visor/shared/calendar/calendar-sources';
import type { Cron } from '@visor/shared/crons/crons';
import { Button } from '@visor/ui/controls/controls';
import { Check, Minus } from 'lucide-react';
import { useRef } from 'react';
import type { CSSProperties, FC, ReactNode } from 'react';
import { CheckboxButton, CheckboxField, CheckboxGroup, Label } from 'react-aria-components';

import {
  FILTER_KINDS,
  showAll,
  showCalendars,
  showCrons,
  showKinds,
  useHidden,
} from './calendar-filter';
import type { FilterKind } from './calendar-filter';
import { ITEM_LABELS } from './calendar-items';
import { calendarLook, kindStyle, lookStyle } from './calendar-style';
import { CalendarItemIcon } from './CalendarItemIcon';
import { useReadable } from './useReadable';
import '~/web/settings/assets/checkbox.css';
import '~/web/settings/assets/settings.css';

type FilterOptionProps = {
  value: string;
  kind?: FilterKind;
  icon?: CalendarIcon;
  style?: CSSProperties;
  children: ReactNode;
};

const FilterOption: FC<FilterOptionProps> = ({ value, kind, icon, style, children }) => (
  <CheckboxField value={value}>
    <CheckboxButton
      className="settings-checkbox calendar-filter-option"
      data-kind={kind}
      style={style}
    >
      <span className="settings-check-indicator" aria-hidden="true">
        <Check size={14} />
      </span>
      {kind && <CalendarItemIcon kind={kind} />}
      {icon && <CalendarItemIcon kind="home" icon={icon} />}
      {children}
    </CheckboxButton>
  </CheckboxField>
);

const SOURCES = [
  { source: 'home-assistant', title: 'Home Assistant' },
  { source: 'google', title: 'Google' },
] as const;

type SourceGroupProps = {
  source: 'home-assistant' | 'google';
  title: string;
  calendars: CalendarInfo[];
};

type SourceCheckboxProps = {
  title: string;
  shown: number;
  total: number;
  onChange: (on: boolean) => void;
};

const SourceCheckbox: FC<SourceCheckboxProps> = ({ title, shown, total, onChange }) => (
  <CheckboxField
    isSelected={shown === total}
    isIndeterminate={shown > 0 && shown < total}
    onChange={onChange}
  >
    <CheckboxButton className="settings-checkbox calendar-filter-source">
      {({ isIndeterminate }) => (
        <>
          <span className="settings-check-indicator" aria-hidden="true">
            {isIndeterminate ? <Minus size={14} /> : <Check size={14} />}
          </span>
          {title}
        </>
      )}
    </CheckboxButton>
  </CheckboxField>
);

const CalendarOption: FC<{ calendar: CalendarInfo }> = ({ calendar }) => {
  const look = calendarLook(calendar, useReadable());

  return (
    <FilterOption value={calendar.key} icon={look.icon} style={lookStyle(look)}>
      {calendar.name}
    </FilterOption>
  );
};

// A source hidden as a whole, as an older filter or Settings does, shows all its calendars off.
const SourceGroup: FC<SourceGroupProps> = ({ source, title, calendars }) => {
  const hidden = useHidden();
  const keys = calendars.map((calendar) => calendar.key);

  if (!keys.length) return null;

  const shown = hidden.calendars.has(source)
    ? []
    : keys.filter((key) => !hidden.calendars.has(key));

  return (
    <div className="calendar-filter-group">
      <SourceCheckbox
        title={title}
        shown={shown.length}
        total={keys.length}
        onChange={(on) => showCalendars(source, keys, on ? keys : [])}
      />
      <CheckboxGroup
        className="calendar-filter-group"
        aria-label={`${title} calendars`}
        value={shown}
        onChange={(next) => showCalendars(source, keys, next)}
      >
        {calendars.map((calendar) => (
          <CalendarOption key={calendar.key} calendar={calendar} />
        ))}
      </CheckboxGroup>
    </div>
  );
};

const KindsGroup: FC = () => {
  const filter = useHidden();
  const kinds = [...FILTER_KINDS];

  return (
    <CheckboxGroup
      className="calendar-filter-group"
      value={kinds.filter((kind) => !filter.kinds.has(kind))}
      onChange={(shown) => showKinds(kinds, shown)}
    >
      <Label className="calendar-filter-heading">Kinds</Label>
      {kinds.map((kind) => (
        <FilterOption key={kind} value={kind} kind={kind} style={kindStyle(kind)}>
          {ITEM_LABELS[kind]}
        </FilterOption>
      ))}
    </CheckboxGroup>
  );
};

const SchedulesGroup: FC<{ schedules: Cron[] }> = ({ schedules }) => {
  const filter = useHidden();
  const crons = schedules.map((cron) => cron.id);

  return (
    <CheckboxGroup
      className="calendar-filter-group"
      value={crons.filter((id) => !filter.crons.has(id))}
      onChange={(shown) => showCrons(crons, shown)}
      isDisabled={filter.kinds.has('run')}
    >
      <Label className="calendar-filter-heading">Schedules</Label>
      {schedules.map((cron) => (
        <FilterOption key={cron.id} value={cron.id}>
          {cron.name}
        </FilterOption>
      ))}
    </CheckboxGroup>
  );
};

type CalendarFilterPanelProps = { calendars: CalendarInfo[]; schedules: Cron[]; hidden: number };

export const CalendarFilterPanel: FC<CalendarFilterPanelProps> = ({
  calendars,
  schedules,
  hidden,
}) => {
  const panel = useRef<HTMLDivElement>(null);

  // Show all goes once nothing's hidden, so focus stays in the panel.
  const reset = () => {
    panel.current?.querySelector('input')?.focus();
    showAll();
  };

  return (
    <div className="calendar-filter" ref={panel}>
      <KindsGroup />
      {SOURCES.map(({ source, title }) => (
        <SourceGroup
          key={source}
          source={source}
          title={title}
          calendars={calendars.filter((calendar) => calendar.source === source)}
        />
      ))}
      {schedules.length > 0 && <SchedulesGroup schedules={schedules} />}
      {hidden > 0 && (
        <Button className="button" onPress={reset}>
          Show all
        </Button>
      )}
    </div>
  );
};
