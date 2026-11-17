import { useSelector } from '@tanstack/react-form';
import { type Todo, type TodoStart } from '@visor/shared/todo-list';
import { sameWords, todoStartKind } from '@visor/shared/todo-start';
import { Button, Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { type FC, useState } from 'react';

import { ModelChoiceChips, WorkflowChoice } from '@/web/orchestration/LineChoices';

import { useStartPlan, useStartPress } from './start-hooks';
import { useTodoStates } from './todo-state';
import { StartButton, StartOrWork } from './TodoStart';
import type { useTodoForm } from './useTodoForm';

type Draft = ReturnType<typeof useTodoForm>;

type ChoicesProps = { draft: Draft; title: string };

/**
 * How Start runs it, chosen ahead: workflow or chat, model and effort. They save with the to-do
 * and never start anything.
 */
const StartChoices: FC<ChoicesProps> = ({ draft: { form }, title }) => {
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
    </div>
  );
};

const LITERAL = "Mentions and skills in it aren't run until you edit the text yourself.";

// Words go word for word when the owner didn't write them here. Hover or focus explains it, and a
// press, as on a phone, shows the explanation beside it.
const SentAsWritten: FC = () => {
  const [open, setOpen] = useState(false);

  return (
    <>
      <TooltipTrigger>
        <Button className="todo-start-literal" aria-expanded={open} onPress={() => setOpen(!open)}>
          Sent as written
        </Button>
        <Tooltip>{LITERAL}</Tooltip>
      </TooltipTrigger>
      {open && <span className="todo-start-reason">{LITERAL}</span>}
    </>
  );
};

type StartBarProps = {
  draft: Draft;
  todo: Todo;
  onStarted: () => void;
  onSelect: (key: string) => void;
};

// Whether Start sends the words as they are: when the owner didn't write them here and an edit
// keeps their words, as the server compares them.
const useSentAsWritten = (draft: Draft, todo: Todo) => {
  const values = useSelector(draft.form.store, (state) => state.values);

  return (
    !todo.ownerWrote &&
    todoStartKind({ ...todo, ...values, start: values.start }) !== 'ticket' &&
    sameWords(values, todo)
  );
};

/**
 * The details' Start, with its choices, saving what changed first so Start runs what's shown, from
 * the revision what's shown was read at. Where its work stands takes Start's place once it's going.
 */
export const TodoStartBar: FC<StartBarProps> = ({ draft, todo, onStarted, onSelect }) => {
  const values = useSelector(draft.form.store, (state) => state.values);
  const shown = { ...todo, ...values, start: values.start };
  const state = useTodoStates([todo]).get(todo.id);
  const plan = useStartPlan(shown, state?.ranBefore ?? false);
  const press = useStartPress(todo, onSelect);
  const literal = useSentAsWritten(draft, todo);

  const revisionOf = () =>
    draft.changed
      ? draft.save().then(
          (saved) => saved.revision,
          () => undefined,
        )
      : draft.revision;

  return (
    <div className="todo-start-bar">
      <StartChoices draft={draft} title={values.title} />
      <div className="todo-start-go">
        <StartOrWork
          work={state?.work}
          label={plan.label}
          conversations={draft.conversations}
          onSelect={(key) => {
            onStarted();
            onSelect(key);
          }}
          prominent
        >
          {literal && <SentAsWritten />}
          <StartButton
            prominent
            label={plan.label}
            refusal={plan.refusal ?? (draft.canSave ? undefined : draft.problem)}
            pending={press.pending || draft.pending}
            onPress={() => press.press(revisionOf, onStarted)}
          />
        </StartOrWork>
      </div>
    </div>
  );
};
