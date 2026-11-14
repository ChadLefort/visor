import { useForm, useSelector } from '@tanstack/react-form';
import { TodoInputSchema } from '@visor/shared/todo-list';
import { IconButton, Input, Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { draftForm, onDraftSubmit, resetDraft } from '@visor/ui/form';
import { Bone } from '@visor/ui/Skeleton';
import { toast } from '@visor/ui/toast';
import { useTextFieldVim } from '@visor/ui/vim/useTextFieldVim';
import { VimMode } from '@visor/ui/vim/VimMode';
import { Plus } from 'lucide-react';
import { type FC, useRef, useState } from 'react';
import { FieldError, Form, TextField } from 'react-aria-components';

import { useTodoActions } from './hooks';
import './assets/todos.css';

const useQuickCapture = () => {
  const actions = useTodoActions();
  const input = useRef<HTMLInputElement>(null);
  const vim = useTextFieldVim();
  const [saved, setSaved] = useState('');

  const form = useForm({
    ...draftForm({ title: '' }, (draft) =>
      TodoInputSchema.safeParse({ ...draft, notes: '' }).success
        ? undefined
        : 'Give the to-do a title of up to 300 characters.',
    ),
    onSubmit: async ({ value }) => {
      // The title stays in the field, so Enter is there for another go.
      await actions.mutateAsync(
        { action: 'create', input: { title: value.title.trim(), notes: '' } },
        { onError: (error) => toast.error("Couldn't add the to-do", { error }) },
      );
      setSaved(`Added ${value.title.trim()}.`);
      resetDraft(form);
      // The field stays focusable while it saves, so the next one can be typed straight away, in
      // insert mode as the composer is after sending.
      input.current?.focus();
      vim.insert(input.current);
    },
  });

  const pending = useSelector(form.store, (state) => state.isSubmitting);
  const canSubmit = useSelector(form.store, (state) => state.canSubmit);

  return { form, input, vim, saved, pending, canSubmit };
};

type QuickCaptureProps = {
  /** The add button sits inside the field's end, so the field spans a narrow card. */
  inset?: boolean;
};

/** Where the field goes while its page loads, as tall as the field. */
export const QuickCaptureBone: FC<QuickCaptureProps> = ({ inset }) => (
  <div className="todo-capture" data-inset={inset || undefined} aria-hidden="true">
    <Bone className="bone-field todo-capture-bone" />
  </div>
);

export const QuickCapture: FC<QuickCaptureProps> = ({ inset }) => {
  const { form, input, vim, saved, pending, canSubmit } = useQuickCapture();

  return (
    <div className="todo-capture" data-inset={inset || undefined}>
      <Form className="todo-capture-form" onSubmit={onDraftSubmit(form)}>
        <form.Field name="title">
          {(field) => (
            <TextField
              className="field"
              aria-label="Add a to-do"
              name="title"
              value={field.state.value}
              onChange={field.handleChange}
              isRequired
              isReadOnly={pending}
              maxLength={300}
            >
              <Input ref={input} vim={vim} placeholder="What needs doing?" />
              <VimMode mode={vim.mode} />
              <FieldError />
            </TextField>
          )}
        </form.Field>
        <TooltipTrigger>
          <IconButton
            label={pending ? 'Adding to-do' : 'Add to-do'}
            className="button button-approve todo-capture-submit"
            type="submit"
            isDisabled={!canSubmit || pending}
          >
            <Plus size={18} aria-hidden="true" />
          </IconButton>
          <Tooltip>Add to-do</Tooltip>
        </TooltipTrigger>
      </Form>
      <span className="sr-only" role="status">
        {saved}
      </span>
    </div>
  );
};
