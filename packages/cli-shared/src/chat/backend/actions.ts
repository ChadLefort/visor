import type { ApplyCouncil, EditCouncil } from '@visor/shared/agents/council';
import { CalendarEventSchema, relinkedEvent } from '@visor/shared/calendar/calendar';
import { chatLinkBody } from '@visor/shared/chats/chat-links';
import type { ChatLinkChange } from '@visor/shared/chats/chat-links';
import { RemovedSchema } from '@visor/shared/chats/chats';
import type { NewChatSchema } from '@visor/shared/chats/chats';
import { RestoredMessageSchema } from '@visor/shared/chats/conversation';
import { TicketSchema } from '@visor/shared/chats/ticket';
import type { StartRuntime } from '@visor/shared/chats/workspace-runtimes';
import type { FileMention } from '@visor/shared/code/file-mentions';
import { GIT_ROUTES } from '@visor/shared/git/git';
import type { GitAction, GitActionRequest, GitAsk } from '@visor/shared/git/git';
import type { PinInput } from '@visor/shared/home/pins';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import type { AgentSettings } from '@visor/shared/models/model-options';
import type { SnoozeRequest } from '@visor/shared/notifications/snooze';
import { TodoSchema, TodoWorkSchema } from '@visor/shared/todos/todo-list';
import type { Todo, TodoInput } from '@visor/shared/todos/todo-list';
import type { CombineRuns, SplitLine } from '@visor/shared/workflow/orchestration';
import * as z from 'zod/mini';

import type { ChatBackend } from './client';

export const LINKED_THROUGH = 'Another todo or event links this one, so it stays linked.';

const AnySchema = z.unknown();

export const conversationPath = (key: string) => `/api/tickets/${encodeURIComponent(key)}`;

const StartedSchema = z.pick(TicketSchema, { key: true });

export const startChat = (backend: ChatBackend, input: z.input<typeof NewChatSchema>) =>
  backend.post('/api/chats', input, StartedSchema);

export const startTicket = (backend: ChatBackend, key: string, runtime: StartRuntime) =>
  backend.post(
    `/api/jira/${encodeURIComponent(key)}/start`,
    runtime === 'project' ? {} : { workspaceRuntime: runtime },
    StartedSchema,
  );

const StartedTodoSchema = z.object({
  todo: TodoSchema,
  key: z.string(),
  on: z.optional(z.string()),
  progress: TodoWorkSchema,
});

export const todoActions = (backend: ChatBackend) => {
  const post = <T>({ id }: Todo, action: string, body: object, schema: z.core.$ZodType<T>) =>
    backend.post(`/api/todos/${id}/${action}`, body, schema);

  const revised = (todo: Todo, action: string) =>
    post(todo, action, { revision: todo.revision }, TodoSchema);

  return {
    add: (input: TodoInput) => backend.post('/api/todos', input, TodoSchema),
    edit: (todo: Todo, input: TodoInput) =>
      post(todo, 'edit', { ...input, revision: todo.revision }, TodoSchema),
    complete: (todo: Todo) => revised(todo, 'complete'),
    reopen: (todo: Todo) => revised(todo, 'reopen'),
    remove: (todo: Todo) => post(todo, 'delete', { revision: todo.revision }, AnySchema),
    start: (todo: Todo) =>
      post(todo, 'start', { revision: todo.revision, action: 'run' }, StartedTodoSchema),
  };
};

type EventLink = {
  id: string;
  field: Parameters<typeof relinkedEvent>[1];
  linked: string;
  set: boolean;
};

export const linkEvent = async (backend: ChatBackend, { id, field, linked, set }: EventLink) => {
  const path = `/api/calendar/${encodeURIComponent(id)}`;
  const event = await backend.get(path, CalendarEventSchema);

  if (!set && !event.links?.[field]?.includes(linked)) throw new Error(LINKED_THROUGH);

  await backend.post(`${path}/edit`, relinkedEvent(event, field, linked, set), CalendarEventSchema);
};

export const deleteLocalTask = (backend: ChatBackend, id: string, revision: number) =>
  backend.post(`/api/local-tasks/${encodeURIComponent(id)}/delete`, { revision }, AnySchema);

export const setPinned = (backend: ChatBackend, key: string, pinned: boolean) =>
  backend.post('/api/pins', { pin: { kind: 'item', key }, pinned } satisfies PinInput, AnySchema);

export const snoozeChat = (backend: ChatBackend, key: string, until?: Date) => {
  const body: SnoozeRequest = until ? { key, until: until.toISOString() } : { key, seconds: null };

  return backend.post('/api/conversations/snooze', body, AnySchema);
};

export const saveVim = (backend: ChatBackend, enabled: boolean) =>
  backend.post('/api/vim', { enabled }, AnySchema);

type SentWith = { fileMentions?: FileMention[]; images?: ImageAttachment[] };

export const conversationActions = (backend: ChatBackend, key: string) => {
  const post = (action: string, body: object = {}) =>
    backend.post(`${conversationPath(key)}/${action}`, body, AnySchema);

  const onRun = (run: string, action: string, body?: object) =>
    post(`runs/${encodeURIComponent(run)}/${action}`, body);

  return {
    send: (content: string, id: string, { fileMentions = [], images = [] }: SentWith = {}) =>
      post('messages', { content, fileMentions, images, readMentions: true, requestId: id }),
    aside: (content: string, folder?: string, images: ImageAttachment[] = []) =>
      startChat(backend, {
        content,
        folder,
        images,
        mode: 'folder',
        sideOf: key,
        readMentions: true,
      }),
    steer: (agent: string, content: string, id: string) =>
      post(`agents/${encodeURIComponent(agent)}/messages`, { content, requestId: id }),
    shell: (command: { command: string; shared: boolean }, id: string) =>
      post('shell', { ...command, requestId: id }),
    stopShell: (id: string) => post('shell/stop', { requestId: id }),
    stop: () => post('stop'),
    approve: (stage: string) => post('approve', { stage }),
    mode: (mode: 'auto' | 'manual') => post('mode', { mode }),
    compact: (instructions: string) => post('compact', instructions ? { instructions } : {}),
    phone: (service: string) => post('phone', { service }),
    todo: (subject: string) => post('todos', { subject }),
    settings: (settings: AgentSettings) => post('settings', settings),
    permission: (id: string, optionId?: string) => post('permission', { id, optionId }),
    dismissReplies: (offer: string) => post('replies/dismiss', { offer }),
    retryHandOff: (id: string, withoutModel?: true) =>
      post('hand-offs/retry', { id, withoutModel }),
    sendNow: (id: string) => post('send-now', { id }),
    sendAllNow: (ids: string[]) => post('send-all-now', { ids }),
    saveSplit: (lines: SplitLine[]) => post('split', { lines }),
    startSplit: (lines: SplitLine[]) => post('split/start', { lines }),
    combineRuns: (input: CombineRuns) => post('split/combine', input),
    stopRun: (run: string) => onRun(run, 'stop'),
    moveRun: (run: string, instance: string) => onRun(run, 'move', { instance }),
    carryOnRun: (run: string, stage: string) => onRun(run, 'carry-on', { stage }),
    saveCouncil: (edit: EditCouncil) => post('council', edit),
    startCouncil: (edit: EditCouncil) => post('council/start', edit),
    dismissCouncil: (id: string) => post('council/dismiss', { id }),
    stopCouncil: (run: string) => post(`council/runs/${encodeURIComponent(run)}/stop`),
    applyCouncil: (run: string, pick: ApplyCouncil) =>
      post(`council/runs/${encodeURIComponent(run)}/apply`, pick),
    rename: (title: string) => post('title', { title }),
    moveToProject: (folder: string) => post('move-to-project', { folder }),
    continueAsChat: () => post('continue-as-chat'),
    finish: () => post('finish'),
    link: (change: ChatLinkChange) => post('links', chatLinkBody(change)),
    remove: (withRuns: { runs?: boolean; seen?: string[] } = {}) =>
      backend.post(`${conversationPath(key)}/remove`, withRuns, RemovedSchema),
    withdraw: (id: string) =>
      backend.post(`${conversationPath(key)}/withdraw`, { id }, RestoredMessageSchema),
  };
};

export const gitPath = (path: string, key: string, query: Record<string, string> = {}) =>
  `${path}?${new URLSearchParams({ key, ...query })}`;

type GitRoute<T> = { path: string; answer: z.core.$ZodType<T> };

export const gitActions = (backend: ChatBackend, key: string) => {
  const post = <T>({ path, answer }: GitRoute<T>, body: object, signal?: AbortSignal) =>
    backend.post(gitPath(path, key), body, answer, signal);

  return {
    preview: (action: GitAction) => post(GIT_ROUTES.preview, action),
    act: (request: GitActionRequest) => post(GIT_ROUTES.action, request),
    undo: (id: string) => post(GIT_ROUTES.undo, { id, override: false }),
    ask: (asked: GitAsk) => post(GIT_ROUTES.ask, asked),
    commitMessage: (signal: AbortSignal) => post(GIT_ROUTES.commitMessage, {}, signal),
  };
};

export type ConversationActions = ReturnType<typeof conversationActions>;
