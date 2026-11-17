import type { Todo, TodoWork } from '@visor/shared/todo-list';
import { isChat, stageNameOf, type Ticket } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { StatusIcon } from '@visor/ui/ui';
import { Play } from 'lucide-react';
import { type FC, type ReactNode, useId } from 'react';

import { InstanceUnanswered } from '@/web/instances/InstanceUnanswered';
import { LinkedInstanceMark } from '@/web/instances/LinkedInstanceMark';

import { useOpenThere } from './open-there';
import { useHeldByOther } from './start-hold';
import { useInstanceNames, useStartPlan, useStartPress } from './start-hooks';
import type { TodoState } from './todo-state';

type StartButtonProps = {
  label: string;
  /** Why Start would be refused, shown beside it, which disables it. */
  refusal?: string;
  /** A press is going, so another does nothing. */
  pending: boolean;
  onPress: () => void;
  /** Start leads as the filled primary button, unless it's refused, when it reads as disabled. */
  prominent?: boolean;
};

/**
 * Start, saying what it starts, and why it can't when it can't. Disabled, it stays in the tab order
 * and among a row's arrow keys, so the reason it's described by is read, and a press does nothing.
 */
export const StartButton: FC<StartButtonProps> = ({
  label,
  refusal,
  pending,
  onPress,
  prominent,
}) => {
  const reason = useId();
  const blocked = Boolean(refusal) || pending;

  return (
    <>
      <Button
        className={`button ${prominent && !refusal ? 'button-approve' : ''} todo-start`}
        aria-disabled={blocked || undefined}
        aria-describedby={refusal ? reason : undefined}
        onPress={() => {
          if (!blocked) onPress();
        }}
      >
        <Play size={14} aria-hidden="true" />
        <span>{label}</span>
      </Button>
      {refusal && (
        <span id={reason} className="todo-start-reason">
          {refusal}
        </span>
      )}
    </>
  );
};

type Going = Extract<TodoWork, { state: 'in-progress' | 'needs-you' }>;

const progressWords = (progress: Going, conversation: Ticket | undefined) => {
  if (progress.state === 'needs-you') return 'Needs you';

  return conversation && !isChat(conversation)
    ? `Working, ${stageNameOf(conversation, conversation.stage)}`
    : 'Working';
};

type ProgressChipProps = {
  progress: Going;
  conversations: Ticket[];
  onSelect: (key: string) => void;
};

/** Where the work Start made stands, opening its conversation, here or on its instance. */
const ProgressChip: FC<ProgressChipProps> = ({ progress, conversations, onSelect }) => {
  const { on } = progress;
  const name = useInstanceNames();
  const there = useOpenThere();
  const conversation = conversations.find((item) => item.key === progress.key);
  const words = progressWords(progress, on ? undefined : conversation);
  const label = on ? `${words} on ${name(on)}` : words;

  return (
    <>
      <Button
        className="todo-chip"
        data-tone={progress.state === 'needs-you' ? 'warning' : 'accent'}
        aria-label={`${label}: open ${conversation?.summary ?? 'its conversation'}`}
        onPress={() => (on ? void there.open(on, progress.key, name(on)) : onSelect(progress.key))}
      >
        <StatusIcon
          status={conversation?.status ?? (progress.state === 'needs-you' ? 'waiting' : 'running')}
          label={words}
        />
        <span>{words}</span>
        {on && <LinkedInstanceMark url={on} name={name(on)} />}
      </Button>
      <InstanceUnanswered name={there.unanswered} />
    </>
  );
};

/** Work on a linked instance that didn't answer: where it stands is unknown, not "not started". */
const UnknownChip: FC<{ on: string }> = ({ on }) => {
  const name = useInstanceNames();

  return (
    <span className="todo-chip">
      <span>Unknown</span>
      <LinkedInstanceMark url={on} name={name(on)} label={`on ${name(on)}`} />
    </span>
  );
};

// Start's place while where its work stands hasn't been answered: its size, with nothing to press.
const StartWaiting: FC<{ label: string; prominent?: boolean }> = ({ label, prominent }) => (
  <span
    className={`button ${prominent ? 'button-approve' : ''} todo-start todo-start-waiting`}
    data-label={label}
    aria-hidden="true"
  />
);

type StartOrWorkProps = {
  work: TodoWork | undefined;
  /** What Start would say, for the size of its place while the answer is awaited. */
  label: string;
  conversations: Ticket[];
  onSelect: (key: string) => void;
  prominent?: boolean;
  /** Start itself, shown only once the answer says the work hasn't started. */
  children: ReactNode;
};

/**
 * Start while a todo's work hasn't started, or else where that work stands: on a row and in the
 * details alike. A quiet placeholder while the instance it's on hasn't said yet.
 */
export const StartOrWork: FC<StartOrWorkProps> = ({
  work,
  label,
  conversations,
  onSelect,
  prominent,
  children,
}) => {
  if (!work) return <StartWaiting label={label} prominent={prominent} />;

  if (work.state === 'unknown') return <UnknownChip on={work.on} />;

  if (work.state === 'in-progress' || work.state === 'needs-you')
    return <ProgressChip progress={work} conversations={conversations} onSelect={onSelect} />;

  return children;
};

type RowStartProps = {
  todo: Todo;
  state: TodoState | undefined;
  conversations: Ticket[];
  onSelect: (key: string) => void;
};

const OpenRowStart: FC<RowStartProps> = ({ todo, state, conversations, onSelect }) => {
  const plan = useStartPlan(todo, state?.finished);
  const start = useStartPress(todo, onSelect);

  // Another press holds every Start, so this one waits as it does before its state is known.
  const held = useHeldByOther(todo.id);

  return (
    <StartOrWork
      work={state?.work}
      label={plan.label}
      conversations={conversations}
      onSelect={onSelect}
      prominent
    >
      {held ? (
        <StartWaiting label={plan.label} prominent />
      ) : (
        <StartButton
          label={plan.label}
          refusal={plan.refusal}
          pending={start.pending}
          onPress={() => start.press()}
          prominent
        />
      )}
    </StartOrWork>
  );
};

/** A row's Start, or where its work stands; nothing once the todo is done. */
export const RowStart: FC<RowStartProps> = (props) =>
  props.todo.completedAt ? null : <OpenRowStart {...props} />;
