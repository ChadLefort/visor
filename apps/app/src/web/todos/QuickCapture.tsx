import { useForm, useSelector } from '@tanstack/react-form';
import { MAX_TODO_TITLE, TodoInputSchema } from '@visor/shared/todos/todo-list';
import { IconButton, Input, Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { Bone } from '@visor/ui/feedback/Skeleton';
import { draftForm, onDraftSubmit, resetDraft } from '@visor/ui/forms/form';
import { toast } from '@visor/ui/toasts/toast';
import { useTextFieldVim } from '@visor/ui/vim/useTextFieldVim';
import { VimMode } from '@visor/ui/vim/VimMode';
import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import type { FC } from 'react';
import { FieldError, Form, TextField } from 'react-aria-components';

import { linkedInput, NO_LINKS } from './capture-links';
import type { CapturedLinks } from './capture-links';
import type { CaptureLinksProps } from './CaptureLinks';
import { useTodoActions } from './hooks';
import './assets/todos.css';

type TicketIn = (title: string) => string | undefined;

const useQuickCapture = (ticketIn: TicketIn) => {
  const actions = useTodoActions();
  const input = useRef<HTMLInputElement>(null);
  const vim = useTextFieldVim();
  const [saved, setSaved] = useState('');
  const [links, setLinks] = useState<CapturedLinks>(NO_LINKS);

  const form = useForm({
    ...draftForm({ title: '' }, (draft) =>
      TodoInputSchema.safeParse({ ...draft, notes: '' }).success
        ? undefined
        : `Give the todo a title of up to ${MAX_TODO_TITLE} characters.`,
    ),
    onSubmit: async ({ value }) => {
      await actions.mutateAsync(
        {
          action: 'create',
          input: {
            title: value.title.trim(),
            notes: '',
            ...linkedInput(links, ticketIn(value.title)),
          },
        },
        { onError: (error) => toast.error("Couldn't add the todo", { error }) },
      );
      setSaved(`Added ${value.title.trim()}.`);
      setLinks(NO_LINKS);
      resetDraft(form);
      // The field stays focusable while it saves, so the next one can be typed straight away, in
      // insert mode as the composer is after sending.
      input.current?.focus();
      vim.insert(input.current);
    },
  });

  const pending = useSelector(form.store, (state) => state.isSubmitting);
  const canSubmit = useSelector(form.store, (state) => state.canSubmit);
  const ticket = ticketIn(useSelector(form.store, (state) => state.values.title));

  return { form, input, vim, saved, pending, canSubmit, ticket, links, setLinks };
};

type QuickCaptureProps = {
  inset?: boolean;
  ticketIn?: TicketIn;
  /** A page passes its own, so the others don't load the Link menu. */
  Links?: FC<CaptureLinksProps>;
};

export const QuickCaptureBone: FC<QuickCaptureProps> = ({ inset }) => (
  <div className="todo-capture" data-inset={inset || undefined} aria-hidden="true">
    <Bone className="bone-field todo-capture-bone" />
  </div>
);

const NO_TICKET: TicketIn = () => undefined;

export const QuickCapture: FC<QuickCaptureProps> = ({ inset, ticketIn = NO_TICKET, Links }) => {
  const { form, input, vim, saved, pending, canSubmit, ticket, links, setLinks } =
    useQuickCapture(ticketIn);

  return (
    <div
      className="todo-capture"
      data-inset={inset || undefined}
      data-links={Links ? true : undefined}
    >
      <Form
        className={Links ? 'todo-capture-form field-ring' : 'todo-capture-form'}
        onSubmit={onDraftSubmit(form)}
      >
        <form.Field name="title">
          {(field) => (
            <TextField
              className="field"
              aria-label="Add a todo"
              name="title"
              value={field.state.value}
              onChange={field.handleChange}
              isRequired
              isReadOnly={pending}
              maxLength={MAX_TODO_TITLE}
            >
              <Input ref={input} vim={vim} placeholder="What needs doing?" />
              <VimMode mode={vim.mode} />
              <FieldError />
            </TextField>
          )}
        </form.Field>
        <TooltipTrigger>
          <IconButton
            label={pending ? 'Adding todo' : 'Add todo'}
            className={
              Links
                ? 'icon-button todo-capture-submit'
                : 'button button-approve todo-capture-submit'
            }
            type="submit"
            isDisabled={!canSubmit || pending}
          >
            <Plus size={18} aria-hidden="true" />
          </IconButton>
          <Tooltip>Add todo</Tooltip>
        </TooltipTrigger>
        {Links && <Links links={links} typed={ticket} disabled={pending} onChange={setLinks} />}
      </Form>
      {ticket && !Links && <p className="todo-capture-ticket">Links {ticket}</p>}
      <span className="sr-only" role="status">
        {saved}
      </span>
    </div>
  );
};
