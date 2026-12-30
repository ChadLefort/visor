import { isChat, stageNameOf } from '../chats/ticket';
import type { Ticket } from '../chats/ticket';
import { vmAt } from '../link/vm-address';
import { repositoryName } from '../projects/project-groups';
import type { Project } from '../projects/projects';
import type { InstanceVerdict } from '../workflow/orchestration';
import type { WorkflowChoice } from '../workflow/workflow-config';
import type { Todo, TodoWork } from './todo-list';
import { todoStartKind } from './todo-start';

type Choice = InstanceVerdict & { url: string; online: boolean; todo: InstanceVerdict };

type Named = Pick<Project, 'path' | 'name'>;

export const projectName = (path: string, projects: readonly Named[]) =>
  projects.find((project) => project.path === path)?.name ?? repositoryName(path);

const opens = (todo: Pick<Todo, 'workflow' | 'ticket'>, kind: string, finished: string) =>
  kind === 'ticket' ? finished === todo.ticket : Boolean(todo.workflow);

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

  if (todo.workflow) return 'Start task';

  if (todo.project) return `Start in ${projectName(todo.project, projects)}`;

  const workflow = workflows.find((item) => item.id === todo.start?.workflow);

  return `Start with ${workflow?.name ?? 'its workflow'}`;
};

export const todoInstanceChoices = <T extends Choice>(choices: readonly T[]) =>
  choices.filter(({ url }) => !vmAt(url)).map((choice) => ({ ...choice, ...choice.todo }));

export const instanceRefusal = (name: string, choice: Choice | undefined, sync: boolean) => {
  if (!choice) return `${name} isn't linked any more. Choose this instance.`;

  if (!sync) return `Todo sync is off, so ${name} doesn't have this todo.`;

  if (choice.pickable) return undefined;

  return choice.online
    ? `${name} doesn't have this todo's project repository.`
    : `${name} doesn't answer.`;
};

export const autoTodoWorkflow = (
  todo: Pick<Todo, 'ticket' | 'project'>,
): { name: string; chat?: true } =>
  !todo.ticket && !todo.project
    ? { name: 'Chat', chat: true }
    : { name: todo.ticket ? "Ticket's workflow" : "Project's workflow" };

export const DEFAULT_TODO_MODEL = 'Default model';

export const TODO_SYNC_OFF = 'Turn on Sync todos in Settings to run it on another instance.';

export const DELETE_TODO = {
  title: 'Delete this todo?',
  about:
    'The todo will be removed. Linked conversations, local tasks and agent schedules are kept; its scheduled runs skip from now on.',
  confirm: 'Delete todo',
} as const;

export const completionWords = (todo: Pick<Todo, 'repeat'>, completed: boolean) => {
  if (!completed) return 'Todo reopened.';

  return todo.repeat ? 'Occurrence completed. The next one is added.' : 'Todo completed.';
};

export type GoingWork = Extract<TodoWork, { state: 'in-progress' | 'needs-you' }>;

export const workWords = (progress: GoingWork, conversation: Ticket | undefined) => {
  if (progress.state === 'needs-you') return 'Needs you';

  return conversation && !isChat(conversation)
    ? `Working, ${stageNameOf(conversation, conversation.stage)}`
    : 'Working';
};
