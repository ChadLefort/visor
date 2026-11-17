import { useSelector } from '@tanstack/react-form';
import { useQuery } from '@tanstack/react-query';
import { type Todo, type TodoStart, todoStartKind } from '@visor/shared/todo-list';
import { Button, Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { type FC, useState } from 'react';

import { InstanceUnanswered } from '@/web/instances/InstanceUnanswered';
import { InstanceSelect } from '@/web/orchestration/InstancePicker';
import { useInstanceChoices } from '@/web/orchestration/instances';
import { ModelChoiceChips, WorkflowChoice } from '@/web/orchestration/LineChoices';
import { linkOptions } from '@/web/settings/instances/link-hooks';

import { useInstanceName, useStartPlan, useStartPress } from './start-hooks';
import { todoInstanceChoices } from './todo-start';
import { useTodoStates } from './todo-state';
import { StartButton } from './TodoStart';
import type { useTodoForm } from './useTodoForm';

type Draft = ReturnType<typeof useTodoForm>;

type ChoicesProps = { draft: Draft; title: string };

/** Where a to-do may run: this instance or a linked one, while to-do sync is on. */
const TodoInstancePicker: FC<{ draft: Draft }> = ({ draft: { form, disabled } }) => {
  const values = useSelector(form.store, (state) => state.values);
  const sync = useQuery({ ...linkOptions, staleTime: 60_000 }).data;
  const { choices } = useInstanceChoices(values.project);
  const on = sync?.linked ? sync.sync.todos : false;

  if (!choices.length) return null;

  return (
    <>
      <InstanceSelect
        choices={todoInstanceChoices(choices)}
        value={values.start?.instance}
        isDisabled={disabled || !on}
        onChange={(instance) => form.setFieldValue('start', { ...values.start, instance })}
      />
      {!on && (
        <span className="todo-start-reason">
          Turn on Sync to-dos in Settings to run it on another instance.
        </span>
      )}
    </>
  );
};

/**
 * How Start runs it, chosen ahead: workflow or chat, model and effort, and which instance. They
 * save with the to-do and never start anything.
 */
const StartChoices: FC<ChoicesProps> = ({ draft, title }) => {
  const { form } = draft;
  const values = useSelector(form.store, (state) => state.values);
  const start = values.start ?? {};
  const set = (change: Partial<TodoStart>) => form.setFieldValue('start', { ...start, ...change });
  const plain = !values.ticket && !values.project;

  return (
    <div className="todo-start-choices" role="group" aria-label="How Start runs it">
      <WorkflowChoice
        line={start}
        auto={
          plain
            ? { name: 'Chat', chat: true }
            : { name: values.ticket ? "Ticket's workflow" : "Project's workflow" }
        }
        onChange={set}
      />
      <ModelChoiceChips line={{ ...start, title }} placeholder="Default model" onChange={set} />
      <TodoInstancePicker draft={draft} />
    </div>
  );
};

const LITERAL = "Mentions and skills in it aren't run until you edit the text yourself.";

const elsewhere = (name: string) =>
  `${name} reads nothing in it: no mentions, skills or workflows. Work started on another instance runs under that instance's guard and can't start chats or split.`;

type SentAsWrittenProps = { instance?: string };

// Words go word for word when the owner didn't write them here, or always on another instance.
// Hover or focus explains it, and a press, as on a phone, shows the explanation beside it.
const SentAsWritten: FC<SentAsWrittenProps> = ({ instance }) => {
  const [open, setOpen] = useState(false);
  const why = instance ? elsewhere(instance) : LITERAL;

  return (
    <>
      <TooltipTrigger>
        <Button className="todo-start-literal" aria-expanded={open} onPress={() => setOpen(!open)}>
          {instance ? `Sent as written on ${instance}` : 'Sent as written'}
        </Button>
        <Tooltip>{why}</Tooltip>
      </TooltipTrigger>
      {open && <span className="todo-start-reason">{why}</span>}
    </>
  );
};

// Another linked instance chosen to run it, by its name.
const useOtherInstance = (url: string | undefined) => {
  const link = useQuery({ ...linkOptions, staleTime: 60_000 }).data;
  const name = useInstanceName(url);

  return link?.linked && url !== link.self ? name : undefined;
};

type StartBarProps = {
  draft: Draft;
  todo: Todo;
  onStarted: () => void;
  onSelect: (key: string) => void;
};

/** The details' Start, with its choices, saving what changed first so Start runs what's shown. */
export const TodoStartBar: FC<StartBarProps> = ({ draft, todo, onStarted, onSelect }) => {
  const values = useSelector(draft.form.store, (state) => state.values);
  const shown = { ...todo, ...values, start: values.start };
  const ranBefore = useTodoStates([todo]).get(todo.id)?.ranBefore ?? false;
  const plan = useStartPlan(shown, ranBefore);
  const press = useStartPress(todo, onSelect);

  const instance = useOtherInstance(values.start?.instance);

  // Text edited here is the owner's once saved, so the line waits for what Start would send.
  const literal =
    instance !== undefined ||
    (!todo.ownerWrote &&
      todoStartKind(shown) !== 'ticket' &&
      values.title === todo.title &&
      values.notes === todo.notes);

  const run = async () => {
    const revision = draft.changed
      ? (await draft.save().catch(() => undefined))?.revision
      : todo.revision;

    if (revision !== undefined) press.press(revision, onStarted);
  };

  return (
    <div className="todo-start-bar">
      <StartChoices draft={draft} title={values.title} />
      <div className="todo-start-go">
        {literal && <SentAsWritten instance={instance} />}
        <StartButton
          prominent
          label={plan.label}
          refusal={plan.refusal ?? (draft.canSave ? undefined : draft.problem)}
          pending={press.pending || draft.pending}
          onPress={() => void run()}
        />
        <InstanceUnanswered name={press.unanswered} />
      </div>
    </div>
  );
};
