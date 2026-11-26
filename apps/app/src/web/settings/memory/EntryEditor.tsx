import { useForm, useSelector } from '@tanstack/react-form';
import { MAX_MEMORY_ENTRY } from '@visor/shared/memory';
import { Button, TextArea } from '@visor/ui/controls';
import { draftForm, onDraftSubmit } from '@visor/ui/form';
import { type FC, useEffect, useEffectEvent } from 'react';
import { FieldError, Form, TextField } from 'react-aria-components';

import { cleanEntry, entryProblem } from './entries';

const UNCHANGED = 'Change the entry first.';

type EntryEditorProps = {
  /** What the field starts from: the entry's text, or nothing for a new one. */
  initial: string;
  label: string;
  limit: number;
  /** The memory's entries with this one as typed, to check against its limit. */
  entriesWith: (text: string) => string[];
  /** Saves the cleaned text. A refusal keeps the editor open for another go. */
  onSave: (text: string) => Promise<unknown>;
  /** Closes the editor, with the text it saved, or nothing for Cancel. */
  onDone: (saved?: string) => void;
  onEditingChange: (on: boolean) => void;
};

/** One entry as a text area in place, with Save and Cancel. */
export const EntryEditor: FC<EntryEditorProps> = ({
  initial,
  label,
  limit,
  entriesWith,
  onSave,
  onDone,
  onEditingChange,
}) => {
  const problem = (text: string) =>
    cleanEntry(text) && cleanEntry(text) === cleanEntry(initial)
      ? UNCHANGED
      : entryProblem(text, entriesWith(cleanEntry(text)), limit);

  const form = useForm({
    ...draftForm({ text: initial }, (draft) => problem(draft.text)),
    listeners: { onChange: ({ formApi }) => onEditingChange(!formApi.state.isDefaultValue) },
    onSubmit: async ({ value }) => {
      const saved = cleanEntry(value.text);

      await onSave(saved);
      onEditingChange(false);
      onDone(saved);
    },
  });

  const editingGone = useEffectEvent(() => onEditingChange(false));

  useEffect(() => () => editingGone(), []);

  const text = useSelector(form.store, (state) => state.values.text);
  const dirty = useSelector(form.store, (state) => !state.isDefaultValue);
  const canSubmit = useSelector(form.store, (state) => state.canSubmit);
  const saving = useSelector(form.store, (state) => state.isSubmitting);

  // Only what the owner can fix shows; an untouched or unchanged entry just can't save yet.
  const shown = dirty ? problem(text) : undefined;
  const error = shown === UNCHANGED ? undefined : shown;

  return (
    <Form className="memory-entry-editor" validationBehavior="aria" onSubmit={onDraftSubmit(form)}>
      <form.Field name="text">
        {(field) => (
          <TextField
            className="field"
            aria-label={label}
            value={field.state.value}
            onChange={field.handleChange}
            maxLength={MAX_MEMORY_ENTRY}
            isDisabled={saving}
            isInvalid={Boolean(error)}
            autoFocus
          >
            <TextArea rows={3} />
            <FieldError>{error}</FieldError>
          </TextField>
        )}
      </form.Field>
      <div className="settings-actions">
        <Button
          className="button button-quiet"
          isDisabled={saving}
          onPress={() => {
            onEditingChange(false);
            onDone();
          }}
        >
          Cancel
        </Button>
        <Button className="button button-primary" type="submit" isDisabled={!canSubmit || saving}>
          {saving ? 'Saving...' : 'Save'}
        </Button>
      </div>
    </Form>
  );
};
