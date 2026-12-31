import { agentLabel } from '@visor/shared/agents/agent-label';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { ConversationTodo } from '@visor/shared/todos/todos';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight, Circle, CircleCheck, CircleDot } from 'lucide-react';
import type * as React from 'react';
import { Button, Disclosure, DisclosurePanel, Heading } from 'react-aria-components';

import { AgentGlyph, agentToneStyle } from '~/web/runs/agents/agent-identity';

import { todosDone } from './todos-done';
import '../assets/progress.css';

const STATUS_ICONS = {
  completed: CircleCheck,
  in_progress: CircleDot,
  pending: Circle,
} as const;

type TodoRowProps = { todo: ConversationTodo; agents: StageAgentProgress[] };

const todoName = ({ todo, agents }: TodoRowProps) =>
  [
    `${todo.subject}: ${todo.status.replaceAll('_', ' ')}`,
    ...agents.map((agent) => agentLabel(agent)),
  ].join(', ');

const TodoLabel: React.FC<TodoRowProps> = ({ todo, agents }) => {
  const Icon = STATUS_ICONS[todo.status];

  return (
    <>
      <Icon size={14} className="progress-status" />
      {todo.id.startsWith('owner-') && <span className="progress-owner">You</span>}
      <span className="progress-truncate">{todo.subject}</span>
      {agents.map((agent) => (
        <span
          key={agent.id}
          className="progress-agent-name agent-identity"
          style={agentToneStyle(agent.color)}
        >
          <AgentGlyph agent={agent} />
          {agentLabel(agent)}
        </span>
      ))}
    </>
  );
};

const TodoRow: React.FC<TodoRowProps> = ({ todo, agents }) => (
  <li
    className={todo.status === 'in_progress' ? 'progress-todo progress-active' : 'progress-todo'}
    data-status={todo.status}
  >
    {todo.detail ? (
      <Disclosure className="progress-disclosure">
        <Heading level={4}>
          <Button
            slot="trigger"
            className="progress-row"
            aria-label={todoName({ todo, agents })}
            {...{ [VIM.item]: true }}
          >
            <TodoLabel todo={todo} agents={agents} />
            <ChevronRight size={13} className="progress-chevron" />
          </Button>
        </Heading>
        <DisclosurePanel className="progress-detail">
          <p>{todo.detail}</p>
        </DisclosurePanel>
      </Disclosure>
    ) : (
      // Focusable only for j and k, so they read through every todo; Tab passes it by.
      <div
        role="group"
        className="progress-row"
        aria-label={todoName({ todo, agents })}
        tabIndex={-1}
        {...{ [VIM.item]: true }}
      >
        <TodoLabel todo={todo} agents={agents} />
      </div>
    )}
  </li>
);

type TodoListProps = { todos: ConversationTodo[]; agents: StageAgentProgress[] };

export const TodoList: React.FC<TodoListProps> = ({ todos, agents }) => {
  const row = (todo: ConversationTodo) => (
    <TodoRow key={todo.id} todo={todo} agents={agents.filter((agent) => agent.todo === todo.id)} />
  );

  const done = todosDone(todos);

  const open = [
    ...todos.filter((todo) => todo.status === 'in_progress'),
    ...todos.filter((todo) => todo.status === 'pending'),
  ];

  const visible = open.length ? open : done;
  const folded = open.length ? done : [];

  return (
    <>
      <ul className="progress-tree">{visible.map(row)}</ul>
      {folded.length > 0 && (
        <Disclosure className="progress-overflow">
          <Heading level={4}>
            <Button slot="trigger" className="progress-more" {...{ [VIM.stop]: true }}>
              <ChevronRight size={13} />
              {folded.length} done
            </Button>
          </Heading>
          <DisclosurePanel>
            <ul className="progress-tree">{folded.map(row)}</ul>
          </DisclosurePanel>
        </Disclosure>
      )}
    </>
  );
};
