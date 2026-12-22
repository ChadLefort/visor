import type { ApplyCouncil, EditCouncil } from '@visor/shared/agents/council';
import { chatLinkBody } from '@visor/shared/chats/chat-links';
import type { ChatLinkChange } from '@visor/shared/chats/chat-links';
import { RemovedSchema } from '@visor/shared/chats/chats';
import type { NewChatInput } from '@visor/shared/chats/chats';
import { RestoredMessageSchema } from '@visor/shared/chats/conversation';
import { TicketSchema } from '@visor/shared/chats/ticket';
import type { FileMention } from '@visor/shared/code/file-mentions';
import { GIT_ROUTES } from '@visor/shared/git/git';
import type { GitAction, GitActionRequest, GitAsk } from '@visor/shared/git/git';
import type { PinInput } from '@visor/shared/home/pins';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import type { AgentSettings } from '@visor/shared/models/model-options';
import type { SnoozeRequest } from '@visor/shared/notifications/snooze';
import type { CombineRuns, SplitLine } from '@visor/shared/workflow/orchestration';
import * as z from 'zod/mini';

import type { ChatBackend } from './client';

const AnySchema = z.unknown();

export const conversationPath = (key: string) => `/api/tickets/${encodeURIComponent(key)}`;

export const startChat = (backend: ChatBackend, input: NewChatInput) =>
  backend.post('/api/chats', input, z.pick(TicketSchema, { key: true }));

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

export const conversationActions = (backend: ChatBackend, key: string) => {
  const post = (action: string, body: object = {}) =>
    backend.post(`${conversationPath(key)}/${action}`, body, AnySchema);

  const onRun = (run: string, action: string, body?: object) =>
    post(`runs/${encodeURIComponent(run)}/${action}`, body);

  const requestId = () => crypto.randomUUID();

  return {
    send: (
      content: string,
      fileMentions: FileMention[] = [],
      id = requestId(),
      images: ImageAttachment[] = [],
    ) => post('messages', { content, fileMentions, images, readMentions: true, requestId: id }),
    aside: (content: string, folder?: string, images: ImageAttachment[] = []) =>
      startChat(backend, {
        content,
        folder,
        images,
        mode: 'folder',
        sideOf: key,
        readMentions: true,
      }),
    steer: (agent: string, content: string) =>
      post(`agents/${encodeURIComponent(agent)}/messages`, { content, requestId: requestId() }),
    shell: (command: string, shared: boolean) =>
      post('shell', { command, shared, requestId: requestId() }),
    stopShell: (id: string) => post('shell/stop', { requestId: id }),
    stop: () => post('stop'),
    approve: (stage: string) => post('approve', { stage }),
    mode: (mode: 'auto' | 'manual') => post('mode', { mode }),
    compact: (instructions: string) => post('compact', instructions ? { instructions } : {}),
    phone: (service: string) => post('phone', { service }),
    todo: (subject: string) => post('todos', { subject }),
    settings: (settings: AgentSettings) => post('settings', settings),
    permission: (id: string, optionId?: string) => post('permission', { id, optionId }),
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
