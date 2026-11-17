import { type Todo } from '@visor/shared/todo-list';
import { todoStartKind } from '@visor/shared/todo-start';
import type { Project } from '@visor/shared/types';
import type { WorkflowChoice } from '@visor/shared/workflow-config';

import { instanceStatus } from '@/web/orchestration/instances';

/** A linked instance as a picker offers it: what it can do with the work, and whether it can. */
type Choice = { url: string; status: string; pickable: boolean };

type Named = Pick<Project, 'path' | 'name'>;

/** A project by the name this instance gives it, or its folder's when it isn't one here. */
export const projectName = (path: string, projects: readonly Named[]) =>
  projects.find((project) => project.path === path)?.name ??
  path.split('/').findLast(Boolean) ??
  path;

// Whether a press opens the finished run the server named: the ticket's own, or the Board task's.
const opens = (todo: Pick<Todo, 'workflow' | 'ticket'>, kind: string, finished: string) =>
  kind === 'ticket' ? finished === todo.ticket : Boolean(todo.workflow);

/**
 * What Start says it starts: the ticket, a Board task made before, which runs as its card says,
 * staged work in the project, the workflow chosen for a todo with neither, or a chat. With a
 * finished run the server named, a chat's press makes another chat, and a ticket's or Board task's
 * opens that run.
 */
export const startLabel = (
  todo: Pick<Todo, 'workflow' | 'ticket' | 'project' | 'start'>,
  projects: readonly Named[],
  workflows: readonly WorkflowChoice[],
  finished?: string,
) => {
  const kind = todoStartKind(todo);

  if (finished && kind === 'chat') return 'Start another chat';

  if (finished && opens(todo, kind, finished)) return 'Open the finished run';

  if (kind === 'chat') return 'Start chat';

  if (kind === 'ticket') return `Start ${todo.ticket}`;

  if (todo.workflow) return 'Start Board task';

  if (todo.project) return `Start in ${projectName(todo.project, projects)}`;

  const workflow = workflows.find((item) => item.id === todo.start?.workflow);

  return `Start with ${workflow?.name ?? 'its workflow'}`;
};

/** Where a conversation opens by its key, on any instance: a chat's page, or the work's. */
export const conversationPath = (key: string) =>
  `${key.startsWith('chat-') ? '/chat' : '/development'}/${encodeURIComponent(key)}`;

const CLONES = instanceStatus({ online: true, repository: 'missing', canClone: true }).status;

/**
 * Each linked instance as a todo's picker offers it: one that would clone the project can't take
 * the todo, since Start never clones for one.
 */
export const todoInstanceChoices = <T extends Choice>(choices: readonly T[]) =>
  choices.map((choice) =>
    choice.status === CLONES
      ? { ...choice, ...instanceStatus({ online: true, repository: 'missing', canClone: false }) }
      : choice,
  );

const OFFLINE = instanceStatus({ online: false, repository: 'unknown', canClone: false }).status;

/** Why another instance can't take a todo's Start, in words, or undefined when it can. */
export const instanceRefusal = (name: string, choice: Choice | undefined, sync: boolean) => {
  if (!choice) return `${name} isn't linked any more. Choose this instance.`;

  if (!sync) return `Todo sync is off, so ${name} doesn't have this todo.`;

  if (choice.pickable) return undefined;

  return choice.status === OFFLINE
    ? `${name} doesn't answer.`
    : `${name} doesn't have this todo's project repository.`;
};
