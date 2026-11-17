import { type Todo } from '@visor/shared/todo-list';
import { todoStartKind } from '@visor/shared/todo-start';
import type { Project } from '@visor/shared/types';
import type { WorkflowChoice } from '@visor/shared/workflow-config';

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
 * staged work in the project, the workflow chosen for a to-do with neither, or a chat. With a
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
