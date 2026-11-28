import { useSelector } from '@tanstack/react-form';
import { useQuery } from '@tanstack/react-query';
import { type Todo, type TodoStart } from '@visor/shared/todo-list';
import { sameWords, todoStartKind } from '@visor/shared/todo-start';
import { Button, Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { InstanceName } from '@visor/ui/InstanceMark';
import { ChevronRight, MessageSquare } from 'lucide-react';
import { type FC, useState } from 'react';
import { Button as AriaButton, Disclosure, DisclosurePanel, Heading } from 'react-aria-components';

import { InstanceSelect } from '~/web/orchestration/InstancePicker';
import { useInstanceChoices } from '~/web/orchestration/instances';
import { ModelChoiceChips, WorkflowChoice } from '~/web/orchestration/LineChoices';
import { linkOptions, useLinkMember } from '~/web/settings/instances/link-hooks';

import { useInstanceName, useStartPlan, useStartPress } from './start-hooks';
import { todoInstanceChoices } from './todo-start';
import { useTodoStates } from './todo-state';
import { StartButton, StartOrWork } from './TodoStart';
import type { useTodoForm } from './useTodoForm';

type Draft = ReturnType<typeof useTodoForm>;

type ChoicesProps = { draft: Draft; title: string };

// The linked instances a todo may run on, none while todo sync is off, and the one chosen when
// it isn't linked any more, so the select names it and choosing this instance stays possible.
const useInstanceOptions = (project: string | undefined, chosen: string | undefined) => {
  const sync = useQuery({ ...linkOptions, staleTime: 60_000 }).data;
  const { self, choices } = useInstanceChoices(project);
  const name = useInstanceName(chosen);
  const on = sync?.linked ? sync.sync.todos : false;

  const options = todoInstanceChoices(choices).map((choice) =>
    on ? choice : { ...choice, pickable: false },
  );

  const gone = Boolean(
    sync && chosen && chosen !== self && !choices.some((item) => item.url === chosen),
  );

  return {
    on,
    gone: gone ? name : undefined,
    options:
      gone && chosen && name
        ? [...options, { url: chosen, name, status: 'Not linked', pickable: false }]
        : options,
  };
};

/**
 * Where a todo may run: this instance or a linked one, while todo sync is on. Once one is chosen
 * the select stays usable, so this instance can always be chosen again, with why the one chosen
 * can't take it.
 */
const TodoInstancePicker: FC<{ draft: Draft }> = ({ draft: { form, disabled } }) => {
  const values = useSelector(form.store, (state) => state.values);
  const chosen = values.start?.instance;
  const { on, gone, options } = useInstanceOptions(values.project, chosen);

  if (!options.length) return null;

  return (
    <>
      <InstanceSelect
        choices={options}
        value={chosen}
        isDisabled={disabled || (!on && !chosen)}
        // Above the chips, so the list never covers Start below them.
        placement="top start"
        onChange={(instance) => form.setFieldValue('start', { ...values.start, instance })}
      />
      {gone ? (
        <span className="todo-start-reason">{gone} isn&apos;t linked any more.</span>
      ) : (
        !on && (
          <span className="todo-start-reason">
            Turn on Sync todos in Settings to run it on another instance.
          </span>
        )
      )}
    </>
  );
};

type StartValues = Draft['form']['state']['values'];

// What Start runs with no workflow chosen: a chat, or the workflow of the ticket or project it has.
const autoWorkflow = (values: StartValues) =>
  !values.ticket && !values.project
    ? { name: 'Chat', chat: true as const }
    : { name: values.ticket ? "Ticket's workflow" : "Project's workflow" };

const DEFAULT_MODEL = 'Default model';

/**
 * How Start runs it, chosen ahead: workflow or chat, model and effort, and which instance. They
 * save with the todo and never start anything.
 */
const StartChoices: FC<ChoicesProps> = ({ draft, title }) => {
  const { form } = draft;
  const values = useSelector(form.store, (state) => state.values);
  const start = values.start ?? {};
  const set = (change: Partial<TodoStart>) => form.setFieldValue('start', { ...start, ...change });

  return (
    <div className="todo-start-choices" role="group" aria-label="How Start runs it">
      <WorkflowChoice line={start} auto={autoWorkflow(values)} onChange={set} />
      <ModelChoiceChips line={{ ...start, title }} placeholder={DEFAULT_MODEL} onChange={set} />
      <TodoInstancePicker draft={draft} />
    </div>
  );
};

const LITERAL = "Mentions and skills in it aren't run until you edit the text yourself.";

const elsewhere = (name: string) =>
  `${name} reads nothing in it: no mentions, skills or workflows. Work started on another instance runs under that instance's guard and can't start chats or split.`;

type OtherInstance = { url: string; name: string };

type SentAsWrittenProps = { instance?: OtherInstance };

// The other instance by its badge and full name, as Settings has it there.
const OtherInstanceName: FC<OtherInstance> = ({ url, name }) => {
  const member = useLinkMember(url);

  return <InstanceName name={name} color={member?.color} icon={member?.icon} />;
};

// Words go word for word when the owner didn't write them here, or always on another instance.
// Hover or focus explains it, and a press, as on a phone, shows the explanation beside it.
const SentAsWritten: FC<SentAsWrittenProps> = ({ instance }) => {
  const [open, setOpen] = useState(false);
  const why = instance ? elsewhere(instance.name) : LITERAL;

  return (
    <Disclosure isExpanded={open} onExpandedChange={setOpen} style={{ display: 'contents' }}>
      <TooltipTrigger>
        <Button slot="trigger" className="todo-start-literal">
          {instance ? (
            <>
              Sent as written on <OtherInstanceName {...instance} />
            </>
          ) : (
            'Sent as written'
          )}
        </Button>
        <Tooltip>{why}</Tooltip>
      </TooltipTrigger>
      <DisclosurePanel>{open && <span className="todo-start-reason">{why}</span>}</DisclosurePanel>
    </Disclosure>
  );
};

// Another linked instance chosen to run it, by its name.
const useOtherInstance = (url: string | undefined): OtherInstance | undefined => {
  const link = useQuery({ ...linkOptions, staleTime: 60_000 }).data;
  const name = useInstanceName(url);

  return link?.linked && url && name && url !== link.self ? { url, name } : undefined;
};

type StartBarProps = {
  draft: Draft;
  todo: Todo;
  onStarted: () => void;
  onSelect: (key: string) => void;
};

// Whether Start sends the words as they are: when the owner didn't write them here and an edit
// keeps their words, as the server compares them, or always on another instance.
const useSentAsWritten = (draft: Draft, todo: Todo) => {
  const values = useSelector(draft.form.store, (state) => state.values);
  const instance = useOtherInstance(values.start?.instance);

  const literal =
    instance !== undefined ||
    (!todo.ownerWrote &&
      todoStartKind({ ...todo, ...values, start: values.start }) !== 'ticket' &&
      sameWords(values, todo));

  return { literal, instance };
};

// How Start runs it in a few words, for the folded row on a phone.
const useRunSummary = (draft: Draft) => {
  const values = useSelector(draft.form.store, (state) => state.values);
  const start = values.start ?? {};
  const where = useInstanceName(start.instance) ?? 'This instance';
  const auto = autoWorkflow(values);
  const workflow = start.chat || auto.chat ? 'Chat' : (start.workflow ?? auto.name);

  return [workflow, start.model?.modelId ?? DEFAULT_MODEL, where].join(' · ');
};

type StartBarOptions = { draft: Draft; todo: Todo; folded: boolean };

/**
 * How Start runs it, with whether its words go as they are: open in the details' column, or folded
 * to one row on a phone.
 */
export const TodoStartBar: FC<StartBarOptions> = ({ draft, todo, folded }) => {
  const title = useSelector(draft.form.store, (state) => state.values.title);
  const { literal, instance } = useSentAsWritten(draft, todo);
  const summary = useRunSummary(draft);

  const choices = (
    <>
      <StartChoices draft={draft} title={title} />
      {literal && <SentAsWritten instance={instance} />}
    </>
  );

  if (!folded)
    return (
      <section className="todo-start-bar" aria-label="Run">
        <h3 className="todo-side-heading">Run</h3>
        {choices}
      </section>
    );

  return (
    <Disclosure className="todo-start-bar todo-start-fold">
      <Heading level={3} className="todo-start-fold-heading">
        <AriaButton slot="trigger" className="todo-start-summary" aria-label={`Run: ${summary}`}>
          <MessageSquare size={16} aria-hidden="true" />
          <span className="todo-start-summary-text">{summary}</span>
          <ChevronRight size={16} className="todo-start-summary-chevron" aria-hidden="true" />
        </AriaButton>
      </Heading>
      <DisclosurePanel className="todo-start-fold-panel">{choices}</DisclosurePanel>
    </Disclosure>
  );
};

/**
 * Start, in the footer beside Save, saving what changed first so Start runs what's shown, from the
 * revision what's shown was read at. Where its work stands takes Start's place once it's going.
 */
export const TodoStartGo: FC<StartBarProps> = ({ draft, todo, onStarted, onSelect }) => {
  const values = useSelector(draft.form.store, (state) => state.values);
  const shown = { ...todo, ...values, start: values.start };
  const state = useTodoStates([todo]).get(todo.id);
  const plan = useStartPlan(shown, state?.finished);
  const press = useStartPress(todo, onSelect);

  const revisionOf = () =>
    draft.changed
      ? draft.save().then(
          (saved) => saved.revision,
          () => undefined,
        )
      : draft.revision;

  return (
    <div className="todo-start-go">
      <StartOrWork
        work={state?.work}
        label={plan.label}
        conversations={draft.conversations}
        onSelect={(key) => {
          onStarted();
          onSelect(key);
        }}
      >
        <StartButton
          label={plan.label}
          refusal={plan.refusal ?? (draft.canSave ? undefined : draft.problem)}
          pending={press.pending || draft.pending}
          onPress={() => press.press(revisionOf, onStarted)}
        />
      </StartOrWork>
    </div>
  );
};
