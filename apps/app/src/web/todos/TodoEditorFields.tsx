import { getLocalTimeZone, parseDateTime } from '@internationalized/date';
import { useSelector } from '@tanstack/react-form';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { DatePickerField } from '@visor/ui/DatePickerField';
import { submitDraft } from '@visor/ui/form';
import { PropertyChip, PropertyChips } from '@visor/ui/PropertyChip';
import { TimeZoneField } from '@visor/ui/TimeZoneField';
import { CalendarDays, Globe, Repeat2 } from 'lucide-react';
import { type FC, type ReactNode, useState } from 'react';

import { ItemTitle } from '@/web/planning/ItemFields';
import { LazyMarkdownEditor } from '@/web/shared/markdown-editor/LazyMarkdownEditor';
import { tryParse } from '@/web/shared/try-parse';

import { dueLabel, repeatLabel, todoDueAt } from './todo-dates';
import { useTodoMentions } from './todo-mentions';
import { TodoRepeat } from './TodoRepeat';
import type { useTodoForm } from './useTodoForm';

export type TodoDraftProps = { draft: ReturnType<typeof useTodoForm> };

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
        label="Todo"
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
  <PropertyChips label="Todo details">
    <DueChip draft={draft} />
    <RepeatChip draft={draft} />
    <ZoneChip draft={draft} />
  </PropertyChips>
);

type TodoNotesProps = TodoDraftProps & {
  isNew: boolean;
  /** The dialog's Save button's words, which the save key runs. */
  saveLabel: string;
};

/**
 * The text Start sends, in the app's Markdown editor with `@` for what a todo can mention. A new
 * todo opens on Write; one with text already opens on Preview.
 */
export const TodoNotes: FC<TodoNotesProps> = ({
  draft: { form, disabled, pending, canSave, error, problem },
  isNew,
  saveLabel,
}) => {
  const project = useSelector(form.store, (state) => state.values.project);
  const mentions = useTodoMentions(project);
  const [preview] = useState(() => !isNew && Boolean(form.state.values.notes.trim()));

  return (
    // An Esc the editor used, closing the @ list or leaving insert mode, stays out of the dialog,
    // which would close and lose the draft.
    <div
      className="todo-notes"
      role="group"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && event.defaultPrevented) event.stopPropagation();
      }}
    >
      <form.Field name="notes">
        {(field) => (
          <LazyMarkdownEditor
            label="Notes"
            value={field.state.value}
            onChange={field.handleChange}
            maxLength={30_000}
            isDisabled={disabled}
            mentions={mentions}
            defaultPreview={preview}
            resizeKey="todo-notes"
            save={{
              run: () => submitDraft(form),
              label: pending ? 'Saving...' : saveLabel,
              canSave: canSave && !pending,
              error: error ? errorText(error) : problem,
            }}
          />
        )}
      </form.Field>
    </div>
  );
};
