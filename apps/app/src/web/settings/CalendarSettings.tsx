import { CALENDAR_SOURCES } from '@visor/shared/calendar/calendar-sources';
import type { CalendarInfo, CalendarStyle } from '@visor/shared/calendar/calendar-sources';
import { errorText } from '@visor/ui/api';
import { SelectMenu } from '@visor/ui/controls/SelectMenu';
import { Switch } from '@visor/ui/controls/Switch';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Bone } from '@visor/ui/feedback/Skeleton';
import { useId } from 'react';
import type { FC } from 'react';
import { Label, ListBoxItem, Select, SelectValue } from 'react-aria-components';

import { useCalendars } from '~/web/calendar/hooks';

import { CalendarBones } from './CalendarSkeleton';
import { CalendarStylePicker } from './CalendarStylePicker';
import type { SettingsGroupProps } from './draft';
import { useRememberCounts } from './remembered-counts';
import { turnFailure, useSettingChanges } from './setting-changes';
import { SettingSwitch } from './SettingSwitch';
import './assets/calendar-settings.css';

type CalendarGroupProps = SettingsGroupProps & {
  source: (typeof CALENDAR_SOURCES)[number];
  calendars: CalendarInfo[];
};

const CalendarGroup: FC<CalendarGroupProps> = ({
  source,
  calendars,
  value,
  onChange,
  disabled,
}) => {
  const heading = useId();
  const changes = useSettingChanges();
  const hiddenKeys = new Set(value.hiddenCalendars);
  const sourceOff = source.hideable && hiddenKeys.has(source.id);

  const show = (key: string, name: string, on: boolean) =>
    changes.list('hiddenCalendars', key, !on, turnFailure(on, name));

  const setStyle = (key: string, { color, icon }: CalendarStyle) => {
    const others = Object.entries(value.calendarStyles ?? {}).filter(([item]) => item !== key);
    const style = { ...(color ? { color } : {}), ...(icon ? { icon } : {}) };
    const styles = Object.fromEntries(color || icon ? [...others, [key, style]] : others);

    onChange({ calendarStyles: Object.keys(styles).length ? styles : undefined });
  };

  return (
    <section
      className="calendar-settings-group"
      aria-labelledby={source.hideable ? heading : undefined}
    >
      {source.hideable && (
        <div className="calendar-settings-heading">
          <h3 id={heading}>{source.name}</h3>
          <Switch
            aria-label={`Show ${source.name} calendars`}
            isSelected={!sourceOff}
            isDisabled={disabled}
            onChange={(on) => show(source.id, `${source.name} calendars`, on)}
          />
        </div>
      )}
      <ul data-off={sourceOff || undefined}>
        {calendars.map((calendar) => (
          <li key={calendar.key} className={source.styled ? 'calendar-settings-row' : undefined}>
            {source.styled && (
              <CalendarStylePicker
                calendar={calendar}
                style={value.calendarStyles?.[calendar.key]}
                onChange={(style) => setStyle(calendar.key, style)}
                disabled={Boolean(disabled)}
              />
            )}
            <SettingSwitch
              label={calendar.name}
              description={
                source.writes === 'some' &&
                (calendar.writable ? 'Visor can add events' : 'Read-only')
              }
              isSelected={!hiddenKeys.has(calendar.key)}
              isDisabled={disabled || sourceOff}
              onChange={(on) => show(calendar.key, `the ${calendar.name} calendar`, on)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
};

type NewEventsFieldProps = SettingsGroupProps & {
  calendars: CalendarInfo[] | undefined;
};

const NewEventsField: FC<NewEventsFieldProps> = ({ calendars, value, onChange, disabled }) => {
  const hiddenSources = new Set(value.hiddenCalendars);

  const writable = (calendars ?? []).filter(
    (calendar) => calendar.writable && !hiddenSources.has(calendar.source),
  );

  const chosen = writable.some((calendar) => calendar.key === value.newEventCalendar);

  return (
    <Select
      className="field settings-narrow"
      name="newEventCalendar"
      data-setting-id="newEventCalendar"
      value={chosen ? value.newEventCalendar : 'pi'}
      isDisabled={disabled || writable.length < 2}
      onChange={(key) =>
        onChange({ newEventCalendar: key === 'pi' || key === null ? undefined : String(key) })
      }
    >
      <Label>New events go to</Label>
      <SelectMenu shown={calendars ? <SelectValue /> : <Bone width="40%" />}>
        {writable.map((calendar) => (
          <ListBoxItem key={calendar.key} id={calendar.key}>
            {calendar.name}
          </ListBoxItem>
        ))}
      </SelectMenu>
    </Select>
  );
};

export const CalendarSettings: FC<SettingsGroupProps> = (group) => {
  const list = useCalendars();
  const calendars = list.data?.calendars ?? [];

  useRememberCounts(
    list.data &&
      Object.fromEntries(
        CALENDAR_SOURCES.map((source) => [
          `calendars:${source.id}`,
          calendars.filter((calendar) => calendar.source === source.id).length,
        ]),
      ),
  );

  return (
    <fieldset className="settings-section">
      <legend>Calendars</legend>
      <p className="settings-section-description">
        Hidden calendars also skip Needs you and reminders.
      </p>
      {list.error && <ErrorNotice>{errorText(list.error)}</ErrorNotice>}
      {list.data?.errors.map((error) => (
        <ErrorNotice key={error}>{error}</ErrorNotice>
      ))}
      {!list.error && <NewEventsField {...group} calendars={list.data?.calendars} />}
      {list.isPending && <CalendarBones />}
      {CALENDAR_SOURCES.map((source) => {
        const shown = calendars.filter((calendar) => calendar.source === source.id);

        return shown.length ? (
          <CalendarGroup key={source.id} {...group} source={source} calendars={shown} />
        ) : null;
      })}
    </fieldset>
  );
};
