import { getLocalTimeZone } from '@internationalized/date';
import { useSelector } from '@tanstack/react-form';
import { useNavigate } from '@tanstack/react-router';
import {
  MAX_EVENT_LOCATION,
  MAX_EVENT_NOTES,
  MAX_EVENT_TITLE,
} from '@visor/shared/calendar/calendar';
import type { Ticket } from '@visor/shared/chats/ticket';
import { MAX_LINKS } from '@visor/shared/todos/planning-links';
import { linkableTodos, linkedTodo } from '@visor/shared/todos/todo-list';
import { Input } from '@visor/ui/controls/controls';
import { PropertyChip, PropertyChips } from '@visor/ui/controls/PropertyChip';
import { TimeZoneField } from '@visor/ui/forms/TimeZoneField';
import { CalendarDays, Globe, MapPin } from 'lucide-react';
import type { FC } from 'react';
import { TextField } from 'react-aria-components';

import { LinkPicker } from '~/web/link-picker/LinkPicker';
import { ItemNotes, ItemTitle } from '~/web/planning/ItemFields';
import { conversationChip, todoChip, webLinkChip, webLinks } from '~/web/planning/link-chip-data';
import { LinkChips, WebLinkChip } from '~/web/planning/LinkChips';
import { useSelectedTicket } from '~/web/router/workspace-state';
import { useTodosWith } from '~/web/todos/data';

import { CalendarChip } from './CalendarChip';
import { eventProblems, whenLabel } from './event-draft';
import type { TodoChoice } from './event-draft';
import { EventTimeFields } from './EventTimeFields';
import { useCalendars } from './hooks';
import { ReminderChip } from './ReminderChip';
import type { EventForm } from './useEventForm';

type EventDraftProps = { draft: EventForm };

export const EventTitle: FC<EventDraftProps & { isNew: boolean }> = ({
  draft: { form, pending },
  isNew,
}) => (
  <form.Field name="title">
    {(field) => (
      <ItemTitle
        label="Event"
        value={field.state.value}
        onChange={field.handleChange}
        placeholder="What's happening?"
        maxLength={MAX_EVENT_TITLE}
        isDisabled={pending}
        isNew={isNew}
      >
        <CalendarDays className="item-title-icon" size={22} aria-hidden="true" />
      </ItemTitle>
    )}
  </form.Field>
);

const WhenChip: FC<EventDraftProps> = ({ draft }) => {
  const values = useSelector(draft.form.store, (state) => state.values);

  return (
    <PropertyChip
      label="When"
      value={whenLabel(values)}
      tone={eventProblems(values).end ? 'warning' : undefined}
      icon={<CalendarDays size={15} aria-hidden="true" />}
      isDisabled={draft.pending}
    >
      <EventTimeFields draft={draft} />
    </PropertyChip>
  );
};

const LocationChip: FC<EventDraftProps> = ({ draft: { form, pending } }) => (
  <form.Field name="location">
    {(field) => (
      <PropertyChip
        label="Location"
        value={field.state.value || undefined}
        icon={<MapPin size={15} aria-hidden="true" />}
        isDisabled={pending}
      >
        <TextField
          className="field"
          aria-label="Location"
          value={field.state.value}
          onChange={field.handleChange}
          maxLength={MAX_EVENT_LOCATION}
        >
          <Input placeholder="A room, an address or a link" />
        </TextField>
      </PropertyChip>
    )}
  </form.Field>
);

const ZoneChip: FC<EventDraftProps> = ({ draft: { form, pending } }) => {
  const allDay = useSelector(form.store, (state) => state.values.allDay);
  const timeZone = useSelector(form.store, (state) => state.values.timeZone);

  if (allDay || timeZone === getLocalTimeZone()) return null;

  return (
    <PropertyChip
      label="Time zone"
      value={timeZone.replaceAll('_', ' ')}
      icon={<Globe size={15} aria-hidden="true" />}
      isDisabled={pending}
    >
      <TimeZoneField value={timeZone} onChange={(zone) => form.setFieldValue('timeZone', zone)} />
    </PropertyChip>
  );
};

const EventReminderChip: FC<EventDraftProps> = ({ draft: { form, pending, reminder } }) => {
  const allDay = useSelector(form.store, (state) => state.values.allDay);

  return (
    <form.Field name="reminder">
      {(field) => (
        <ReminderChip
          value={field.state.value}
          allDay={allDay}
          fallback={reminder}
          onChange={field.handleChange}
          isDisabled={pending}
        />
      )}
    </form.Field>
  );
};

// Only a new event picks its calendar; Visor's own stay Visor's.
const EventCalendarChip: FC<EventDraftProps & { isNew: boolean }> = ({ draft, isNew }) => {
  const calendars = useCalendars().data?.calendars.filter(
    (calendar) => calendar.writable && (calendar.source === 'pi' || calendar.source === 'google'),
  );

  if (!isNew || !calendars || calendars.length < 2) return null;

  return (
    <draft.form.Field name="calendar">
      {(field) => (
        <CalendarChip
          value={field.state.value}
          calendars={calendars}
          onChange={field.handleChange}
          isDisabled={draft.pending}
        />
      )}
    </draft.form.Field>
  );
};

export const EventProperties: FC<EventDraftProps & { isNew: boolean }> = ({ draft, isNew }) => (
  <PropertyChips label="Event details">
    <EventCalendarChip draft={draft} isNew={isNew} />
    <WhenChip draft={draft} />
    <LocationChip draft={draft} />
    <ZoneChip draft={draft} />
    <EventReminderChip draft={draft} />
  </PropertyChips>
);

export const EventNotes: FC<EventDraftProps> = ({ draft: { form, pending } }) => (
  <form.Field name="body">
    {(field) => (
      <ItemNotes
        value={field.state.value}
        onChange={field.handleChange}
        maxLength={MAX_EVENT_NOTES}
        isDisabled={pending}
      />
    )}
  </form.Field>
);

type EventLinksProps = EventDraftProps & { todos: TodoChoice[]; conversations: Ticket[] };

export const EventLinks: FC<EventLinksProps> = ({ draft, todos: carried, conversations }) => {
  const { form, pending } = draft;
  const navigate = useNavigate();
  const [, select] = useSelectedTicket();
  const values = useSelector(form.store, (state) => state.values);
  // A linked todo the dashboard doesn't carry, as one done long ago, is asked about by id.
  const todos = useTodosWith(carried, values.todoIds);
  const urls = webLinks(values.urls);
  const without = (list: string[], id: string) => list.filter((item) => item !== id);

  const links = [
    ...values.todoIds.map((id) =>
      todoChip(id, todos, (todo) => void navigate({ to: '/todos', search: { todo } })),
    ),
    ...values.conversationKeys.map((key) => conversationChip(key, conversations, select)),
    ...urls.map(webLinkChip),
  ];

  const link = (field: 'todoIds' | 'conversationKeys', id: string) =>
    form.setFieldValue(field, [...values[field], id].slice(0, MAX_LINKS));

  return (
    <div className="item-links">
      <LinkChips
        label="Linked to this event"
        links={links}
        disabled={pending}
        onRemove={(id) => {
          form.setFieldValue('todoIds', without(values.todoIds, id));
          form.setFieldValue('conversationKeys', without(values.conversationKeys, id));
          form.setFieldValue('urls', without(urls, id).join('\n'));
        }}
        picker={
          <>
            <LinkPicker
              className="filter-chip"
              placement="bottom start"
              offer={{ todos: linkableTodos(todos, []), chats: conversations }}
              linked={{
                todo: values.todoIds.flatMap((id) => linkedTodo(todos, id)?.id ?? []),
                chat: values.conversationKeys,
              }}
              full={[
                ...(values.todoIds.length >= MAX_LINKS ? (['todo'] as const) : []),
                ...(values.conversationKeys.length >= MAX_LINKS ? (['chat'] as const) : []),
              ]}
              isDisabled={pending}
              onLink={(choice) => {
                if (choice.kind === 'todo') link('todoIds', choice.item.id);
                else if (choice.kind === 'chat') link('conversationKeys', choice.key);
              }}
              onUnlink={(choice) => {
                if (choice.kind === 'todo') {
                  form.setFieldValue(
                    'todoIds',
                    values.todoIds.filter(
                      (id) => (linkedTodo(todos, id)?.id ?? id) !== choice.item.id,
                    ),
                  );
                } else if (choice.kind === 'chat') {
                  form.setFieldValue(
                    'conversationKeys',
                    without(values.conversationKeys, choice.key),
                  );
                }
              }}
            />
            <WebLinkChip
              isDisabled={pending}
              onAdd={(url) => form.setFieldValue('urls', [...urls, url].join('\n'))}
            />
          </>
        }
      />
      <EventLinkProblem draft={draft} />
    </div>
  );
};

const EventLinkProblem: FC<Pick<EventLinksProps, 'draft'>> = ({ draft }) => {
  const problem = useSelector(draft.form.store, (state) => eventProblems(state.values).urls);

  return (
    problem && (
      <p className="item-problem" role="alert">
        {problem}
      </p>
    )
  );
};
