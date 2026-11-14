import { getLocalTimeZone, parseDateTime } from '@internationalized/date';
import { useSelector } from '@tanstack/react-form';
import { MAX_LINKS } from '@visor/shared/links';
import type { Todo } from '@visor/shared/todo-list';
import { Button } from '@visor/ui/controls';
import { DatePickerField } from '@visor/ui/DatePickerField';
import { PropertyChip, PropertyChips } from '@visor/ui/PropertyChip';
import { TimeZoneField } from '@visor/ui/TimeZoneField';
import { CalendarDays, Globe, Repeat2 } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import { LinkedTodoEvents } from '@/web/calendar/LinkedTodoEvents';
import { LinkPicker } from '@/web/link-picker/LinkPicker';
import { ItemNotes, ItemTitle } from '@/web/planning/ItemFields';
import { conversationChip, webLinkChip, webLinks } from '@/web/planning/link-chip-data';
import { LinkChips, WebLinkChip } from '@/web/planning/LinkChips';
import { tryParse } from '@/web/shared/try-parse';

import { dueLabel, repeatLabel, todoDueAt } from './todo-dates';
import { TodoRepeat } from './TodoRepeat';
import type { useTodoForm } from './useTodoForm';

type TodoDraftProps = { draft: ReturnType<typeof useTodoForm> };

const dueValue = (value: string) => (value && tryParse(() => parseDateTime(value))) || null;

// The chip reads like the list: "Today, 1:00 PM", or an overdue warning.
const dueChip = (due: string, timeZone: string) => {
  const label = tryParse(() => dueLabel({ dueAt: todoDueAt(due, timeZone), timeZone }));

  return label && { value: `${label.label}, ${label.time}`, overdue: label.overdue };
};

export const TodoTitle: FC<TodoDraftProps & { isNew: boolean; children?: ReactNode }> = ({
  draft: { form, disabled },
  isNew,
  children,
}) => (
  <form.Field name="title">
    {(field) => (
      <ItemTitle
        label="To-do"
        value={field.state.value}
        onChange={field.handleChange}
        placeholder="What needs doing?"
        isDisabled={disabled}
        isNew={isNew}
      >
        {children}
      </ItemTitle>
    )}
  </form.Field>
);

const DueChip: FC<TodoDraftProps> = ({ draft: { form, disabled } }) => {
  const due = useSelector(form.store, (state) => state.values.due);
  const timeZone = useSelector(form.store, (state) => state.values.timeZone);
  const chip = dueChip(due, timeZone);

  return (
    <PropertyChip
      label="Due date"
      value={chip?.value}
      tone={chip?.overdue ? 'warning' : undefined}
      icon={<CalendarDays size={15} aria-hidden="true" />}
      isDisabled={disabled}
    >
      <DatePickerField
        label="Due"
        value={dueValue(due)}
        onChange={(value) => form.setFieldValue('due', value ? value.toString().slice(0, 16) : '')}
        granularity="minute"
      />
      <TimeZoneField value={timeZone} onChange={(zone) => form.setFieldValue('timeZone', zone)} />
      {due && (
        <Button
          className="button button-quiet"
          onPress={() => {
            form.setFieldValue('due', '');
            form.setFieldValue('repeat', undefined);
          }}
        >
          Remove due date
        </Button>
      )}
    </PropertyChip>
  );
};

const RepeatChip: FC<TodoDraftProps> = ({ draft: { form, disabled } }) => {
  const values = useSelector(form.store, (state) => state.values);

  return (
    <PropertyChip
      label="Repeat"
      value={repeatLabel(values.repeat)}
      icon={<Repeat2 size={15} aria-hidden="true" />}
      isDisabled={disabled}
    >
      <TodoRepeat
        value={values.repeat}
        due={values.due}
        timeZone={values.timeZone}
        onChange={(repeat) => form.setFieldValue('repeat', repeat)}
        isDisabled={disabled}
      />
    </PropertyChip>
  );
};

// A time zone other than the owner's is worth saying; the owner's own goes without.
const ZoneChip: FC<TodoDraftProps> = ({ draft: { form, disabled } }) => {
  const timeZone = useSelector(form.store, (state) => state.values.timeZone);
  const due = useSelector(form.store, (state) => state.values.due);

  if (!due || timeZone === getLocalTimeZone()) return null;

  return (
    <PropertyChip
      label="Time zone"
      value={timeZone.replaceAll('_', ' ')}
      icon={<Globe size={15} aria-hidden="true" />}
      isDisabled={disabled}
    >
      <TimeZoneField value={timeZone} onChange={(zone) => form.setFieldValue('timeZone', zone)} />
    </PropertyChip>
  );
};

export const TodoProperties: FC<TodoDraftProps> = ({ draft }) => (
  <PropertyChips label="To-do details">
    <DueChip draft={draft} />
    <RepeatChip draft={draft} />
    <ZoneChip draft={draft} />
  </PropertyChips>
);

export const TodoNotes: FC<TodoDraftProps> = ({ draft: { form, disabled } }) => (
  <form.Field name="notes">
    {(field) => (
      <ItemNotes
        value={field.state.value}
        onChange={field.handleChange}
        maxLength={30_000}
        isDisabled={disabled}
      />
    )}
  </form.Field>
);

type TodoLinksProps = TodoDraftProps & {
  todo?: Todo;
  onOpen?: (key: string) => void;
};

/** Chats and web links the to-do keeps, and the events that name it. */
export const TodoLinks: FC<TodoLinksProps> = ({ draft, todo, onOpen }) => {
  const { form, disabled, conversations } = draft;
  const keys = useSelector(form.store, (state) => state.values.conversationKeys) ?? [];
  const urls = webLinks(useSelector(form.store, (state) => state.values.urlsText));

  const links = [
    ...keys.map((key) => conversationChip(key, conversations, onOpen)),
    ...urls.map(webLinkChip),
  ];

  return (
    <div className="item-links">
      <LinkChips
        label="Linked to this to-do"
        links={links}
        disabled={disabled}
        onRemove={(id) => {
          form.setFieldValue(
            'conversationKeys',
            keys.filter((key) => key !== id),
          );
          form.setFieldValue('urlsText', urls.filter((url) => url !== id).join('\n'));
        }}
        picker={
          <>
            <LinkPicker
              className="filter-chip"
              placement="bottom start"
              offer={{ chats: conversations }}
              linked={{ chat: keys }}
              isDisabled={disabled || keys.length >= MAX_LINKS}
              onLink={(choice) => {
                if (choice.kind === 'chat')
                  form.setFieldValue('conversationKeys', [...keys, choice.key]);
              }}
            />
            <WebLinkChip
              isDisabled={disabled}
              onAdd={(url) => form.setFieldValue('urlsText', [...urls, url].join('\n'))}
            />
          </>
        }
      />
      {todo && <LinkedTodoEvents todoId={todo.id} />}
    </div>
  );
};
