import { LinkedFromSchema, TicketStageSchema } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { isTicketKey } from '@visor/shared/tasks/local-tasks';
import { pathInVm } from '@visor/shared/vms/in-vm';
import * as z from 'zod/mini';

import { chatTitle } from '~/server/chats/chat-title';
import { NewTicketSchema } from '~/server/vm-tickets/admit';

import { GuestChatSchema, GuestMessageSchema } from './guest-route';
import { vmStartsPath } from './paths';
import { createSavedMap } from './saved';

const said = z.optional(z.object({ id: z.string(), at: z.number() }));

const FollowUpSchema = z.object({
  ...z.omit(GuestMessageSchema, { key: true, word: true }).shape,
  said,
});

const StartTicketSchema = z.object({
  ...z.pick(NewTicketSchema, {
    summary: true,
    description: true,
    mode: true,
    workflow: true,
    images: true,
  }).shape,
  stages: z.array(TicketStageSchema).check(z.minLength(1)),
});

export type StartTicket = z.infer<typeof StartTicketSchema>;

const StartSchema = z.object({
  ...z.omit(GuestChatSchema, { word: true }).shape,
  said,
  followUps: z.optional(z.array(FollowUpSchema)),
  linkedFrom: z.optional(LinkedFromSchema),
  ticket: z.optional(StartTicketSchema),
  owner: z.optional(z.object({ id: z.string(), username: z.string(), name: z.string() })),
  vm: z.optional(z.string()),
  startedAt: z.string(),
  error: z.optional(z.string()),
});

export type Start = z.infer<typeof StartSchema>;

const startingWork = ({ key, chat, run, ticket }: Start) =>
  ticket
    ? {
        source: isTicketKey(key) ? ('jira' as const) : ('local' as const),
        kind: 'coding' as const,
        summary: ticket.summary,
        description: ticket.description,
        mode: ticket.mode,
        stage: ticket.stages[0]?.id ?? '',
        stages: ticket.stages,
        ...(ticket.workflow ? { workflow: ticket.workflow } : {}),
      }
    : {
        source: 'local' as const,
        kind: 'chat' as const,
        summary: run?.title ?? chat.title ?? chatTitle(chat.content),
        description: chat.content,
        mode: 'manual' as const,
        stage: 'chat',
        stages: [],
      };

export const startingTicket = (start: Start, vmState: Ticket['vmState']): Ticket => {
  const { key, chat, run, vm, origin, linkedFrom, startedAt, error } = start;

  return {
    key,
    ...startingWork(start),
    conversationId: key,
    status: error ? 'blocked' : 'running',
    results: [],
    createdAt: startedAt,
    updatedAt: startedAt,
    workspaceRuntime: 'vm',
    ...(origin ? { origin } : {}),
    ...(linkedFrom ? { linkedFrom } : {}),
    ...(chat.folder ? { repository: pathInVm(chat.folder) } : {}),
    ...(vm ? { vm } : {}),
    ...(error ? { blocker: error } : {}),
    ...(vmState && !error ? { vmState } : {}),
    starting: {
      message: run?.reportOnly ? run.title : chat.content,
      ...(error ? { error } : {}),
    },
  };
};

type Options = { profile: string; changed: () => void };

export const createSavedStarts = ({ profile, changed }: Options) => {
  const { entries: starts, loaded, save } = createSavedMap(vmStartsPath(profile), StartSchema);

  return {
    starts,
    loaded,
    put: async (start: Start) => {
      starts.set(start.key, start);
      changed();
      await save();
    },
    forget: async (key: string) => {
      if (!starts.delete(key)) return;

      changed();
      await save();
    },
  };
};

export type SavedStarts = ReturnType<typeof createSavedStarts>;
