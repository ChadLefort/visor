import { filledRoute } from './route-path';
import type { RouteParts } from './route-path';

export const API_PATHS = {
  agentDefinitions: '/api/agent-definitions',
  archive: '/api/conversations/archive',
  archived: '/api/conversations/archived',
  availableModels: '/api/models/available',
  calendarSources: '/api/calendar/sources',
  capabilities: '/api/capabilities',
  chatAgent: '/api/chat-agent',
  chats: '/api/chats',
  checkFolder: '/api/folders/check',
  completeTodo: '/api/todos/:id/complete',
  councils: '/api/councils',
  dashboard: '/api/dashboard',
  deleteLocalTask: '/api/local-tasks/:id/delete',
  deleteTodo: '/api/todos/:id/delete',
  editEvent: '/api/calendar/:id/edit',
  editTodo: '/api/todos/:id/edit',
  event: '/api/calendar/:id',
  findTodos: '/api/todos/lookup',
  folders: '/api/folders',
  instanceStatus: '/api/instances/status',
  jiraBoardIssues: '/api/jira/issues/board',
  jiraConnection: '/api/jira/connection',
  jiraIssue: '/api/jira/issues/:key',
  jiraSuggestions: '/api/jira/issues/suggestions',
  link: '/api/link',
  linkRepository: '/api/link/repository',
  linkSignIn: '/api/link/sign-in',
  linkedTodoProgress: '/api/todos/progress/linked',
  movePin: '/api/pins/place',
  moveRow: '/api/sections/move',
  needDismissals: '/api/needs/dismissals',
  needsEvents: '/api/needs/events',
  pins: '/api/pins',
  planning: '/api/planning/:key',
  pull: '/api/github/pulls/:owner/:name/:number',
  pulls: '/api/github/pulls',
  removeUpload: '/api/uploads/:id/remove',
  reopenTodo: '/api/todos/:id/reopen',
  retryModel: '/api/models/retry',
  searchJira: '/api/jira/issues/search',
  searchPulls: '/api/github/pulls/search',
  seen: '/api/conversations/seen',
  settings: '/api/settings',
  sites: '/api/sites',
  snooze: '/api/conversations/snooze',
  startTicket: '/api/jira/:key/start',
  startTodo: '/api/todos/:id/start',
  ticketPulls: '/api/github/tickets/:key/pulls',
  todoEvents: '/api/calendar/todos/:id',
  todoProgress: '/api/todos/progress',
  todos: '/api/todos',
  tools: '/api/tools',
  upload: '/api/uploads/:id',
  uploads: '/api/uploads',
  vim: '/api/vim',
  vms: '/api/vms',
  worktrees: '/api/repositories/worktrees',
} as const;

type ApiPath = keyof typeof API_PATHS;

type FilledPath = {
  [Name in ApiPath]: [RouteParts<(typeof API_PATHS)[Name]>] extends [never] ? never : Name;
}[ApiPath];

export const apiPath = <Name extends FilledPath>(
  name: Name,
  parts: Record<RouteParts<(typeof API_PATHS)[Name]>, string>,
) => filledRoute(API_PATHS[name], parts);
