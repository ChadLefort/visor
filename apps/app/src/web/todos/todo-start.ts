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

/**
 * What Start says it starts: the ticket, staged work in the project, a Board task made before,
 * the workflow chosen for a to-do with neither, or a chat. Once its work has finished, a press
 * makes another chat, while a ticket or Board task answers the run it had, which it opens.
 */
export const startLabel = (
  todo: Pick<Todo, 'workflow' | 'ticket' | 'project' | 'start'>,
  projects: readonly Named[],
  workflows: readonly WorkflowChoice[],
  ranBefore = false,
) => {
  const kind = todoStartKind(todo);

  if (ranBefore) return kind === 'chat' ? 'Start another chat' : 'Open the finished run';

  if (kind === 'chat') return 'Start chat';

  if (kind === 'ticket') return `Start ${todo.ticket}`;

  if (todo.project) return `Start in ${projectName(todo.project, projects)}`;

  if (todo.workflow) return 'Start Board task';

  const workflow = workflows.find((item) => item.id === todo.start?.workflow);

  return `Start with ${workflow?.name ?? 'its workflow'}`;
};
