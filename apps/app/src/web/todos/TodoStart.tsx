import { type Todo, type TodoProgress } from '@visor/shared/todo-list';
import { isChat, stageNameOf, type Ticket } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { StatusIcon } from '@visor/ui/ui';
import { Play } from 'lucide-react';
import { type FC, useId } from 'react';

import { InstanceUnanswered } from '@/web/instances/InstanceUnanswered';

import { useOpenThere } from './open-there';
import { useInstanceNames, useStartPlan, useStartPress } from './start-hooks';
import type { TodoState } from './todo-state';

type StartButtonProps = {
  label: string;
  /** Why Start would be refused, shown beside it, which disables it. */
  refusal?: string;
  pending: boolean;
  onPress: () => void;
  /** The details' Start leads; a row's is quieter. */
  prominent?: boolean;
};

/** Start, saying what it starts, and why it can't when it can't. */
export const StartButton: FC<StartButtonProps> = ({
  label,
  refusal,
  pending,
  onPress,
  prominent,
}) => {
  const reason = useId();

  return (
    <>
      <Button
        className={`button ${prominent ? 'button-approve' : ''} todo-start`}
        isDisabled={Boolean(refusal) || pending}
        aria-describedby={refusal ? reason : undefined}
        onPress={onPress}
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

const progressWords = (progress: TodoProgress, conversation: Ticket | undefined) => {
  if (progress.state === 'needs-you') return 'Needs you';

  return conversation && !isChat(conversation)
    ? `Working, ${stageNameOf(conversation, conversation.stage)}`
    : 'Working';
};

type ProgressChipProps = {
  progress: Exclude<TodoProgress, { state: 'not-started' }>;
  on?: string;
  conversations: Ticket[];
  onSelect: (key: string) => void;
};

/** Where the work Start made stands, opening its conversation, here or on its instance. */
const ProgressChip: FC<ProgressChipProps> = ({ progress, on, conversations, onSelect }) => {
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
        <span>{label}</span>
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
      <span>Unknown on {name(on)}</span>
    </span>
  );
};

type RowStartProps = {
  todo: Todo;
  state: TodoState | undefined;
  conversations: Ticket[];
  onSelect: (key: string) => void;
};

const RowStartButton: FC<Pick<RowStartProps, 'todo' | 'onSelect'>> = ({ todo, onSelect }) => {
  const plan = useStartPlan(todo);
  const start = useStartPress(todo, onSelect);

  return (
    <>
      <StartButton
        label={plan.label}
        refusal={plan.refusal}
        pending={start.pending}
        onPress={() => start.press()}
      />
      <InstanceUnanswered name={start.unanswered} />
    </>
  );
};

/**
 * A row's Start while its work hasn't started, or else where that work stands. Nothing while the
 * instance it's on hasn't said yet, or once the to-do is done.
 */
export const RowStart: FC<RowStartProps> = ({ todo, state, conversations, onSelect }) => {
  if (todo.completedAt) return null;

  const progress = state?.progress;

  if (progress && progress.state !== 'not-started')
    return (
      <ProgressChip
        progress={progress}
        on={state.on}
        conversations={conversations}
        onSelect={onSelect}
      />
    );

  if (state?.on && state.unknown) return <UnknownChip on={state.on} />;

  if (!progress) return null;

  return <RowStartButton todo={todo} onSelect={onSelect} />;
};
