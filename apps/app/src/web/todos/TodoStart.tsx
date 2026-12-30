import type { Ticket } from '@visor/shared/chats/ticket';
import { keyPage } from '@visor/shared/navigation/web-shell';
import { workWords } from '@visor/shared/todos/start-words';
import type { GoingWork } from '@visor/shared/todos/start-words';
import type { Todo, TodoWork } from '@visor/shared/todos/todo-list';
import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { StatusIcon } from '@visor/ui/feedback/ui';
import { Play } from 'lucide-react';
import { useId } from 'react';
import type { FC, ReactNode } from 'react';
import { Button } from 'react-aria-components';

import { InstanceUnanswered } from '~/web/instances/InstanceUnanswered';
import { LinkedInstanceMark } from '~/web/instances/LinkedInstanceMark';
import { useOpenOnInstance } from '~/web/instances/useOpenOnInstance';

import { useHeldByOther } from './start-hold';
import { useInstanceNames, useStartPlan, useStartPress } from './start-hooks';
import type { TodoState } from './todo-state';

type StartButtonProps = {
  label: string;
  refusal?: string;
  pending: boolean;
  onPress: () => void;
  inRow?: boolean;
};

export const StartButton: FC<StartButtonProps> = ({ label, refusal, pending, onPress, inRow }) => {
  const reason = useId();
  const blocked = Boolean(refusal) || pending;

  const button = (
    <Button
      className={`button ${inRow && !refusal ? 'button-approve' : ''} todo-start`}
      aria-disabled={blocked || undefined}
      aria-describedby={refusal ? reason : undefined}
      onPress={() => {
        if (!blocked) onPress();
      }}
    >
      <Play size={14} aria-hidden="true" />
      <span>{label}</span>
    </Button>
  );

  return (
    <>
      {inRow ? (
        <TooltipTrigger>
          {button}
          <Tooltip>{label}</Tooltip>
        </TooltipTrigger>
      ) : (
        button
      )}
      {refusal && (
        <span id={reason} className="todo-start-reason">
          {refusal}
        </span>
      )}
    </>
  );
};

type ProgressChipProps = {
  progress: GoingWork;
  conversations: Ticket[];
  onSelect: (key: string) => void;
};

const ProgressChip: FC<ProgressChipProps> = ({ progress, conversations, onSelect }) => {
  const { on } = progress;
  const name = useInstanceNames();
  const there = useOpenOnInstance();
  const conversation = conversations.find((item) => item.key === progress.key);
  const words = workWords(progress, on ? undefined : conversation);
  const label = on ? `${words} on ${name(on)}` : words;

  return (
    <>
      <Button
        className="todo-chip"
        data-tone={progress.state === 'needs-you' ? 'warning' : 'accent'}
        aria-label={`${label}: open ${conversation?.summary ?? 'its conversation'}`}
        onPress={() =>
          on
            ? void there.open({
                instance: { url: on, name: name(on) },
                page: keyPage(progress.key),
              })
            : onSelect(progress.key)
        }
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

const UnknownChip: FC<{ on: string }> = ({ on }) => {
  const name = useInstanceNames();

  return (
    <span className="todo-chip">
      <span>Unknown</span>
      <LinkedInstanceMark url={on} name={name(on)} label={`on ${name(on)}`} />
    </span>
  );
};

const StartWaiting: FC<{ label: string; prominent?: boolean }> = ({ label, prominent }) => (
  <span
    className={`button ${prominent ? 'button-approve' : ''} todo-start todo-start-waiting`}
    data-label={label}
    aria-hidden="true"
  />
);

type StartOrWorkProps = {
  work: TodoWork | undefined;
  label: string;
  conversations: Ticket[];
  onSelect: (key: string) => void;
  prominent?: boolean;
  children: ReactNode;
};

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

  if (work.state === 'in-progress' || work.state === 'needs-you') {
    return <ProgressChip progress={work} conversations={conversations} onSelect={onSelect} />;
  }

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
          onPress={() => void start.press()}
          inRow
        />
      )}
      {start.question}
    </StartOrWork>
  );
};

export const RowStart: FC<RowStartProps> = (props) =>
  props.todo.completedAt ? null : <OpenRowStart {...props} />;
