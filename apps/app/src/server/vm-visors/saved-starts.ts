import { LinkedFromSchema } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { pathInVm } from '@visor/shared/vms/in-vm';
import * as z from 'zod/mini';

import { chatTitle } from '~/server/chats/chat-title';

import { GuestChatSchema, GuestMessageSchema } from './guest-route';
import { vmStartsPath } from './paths';
import { createSavedMap } from './saved';

const said = z.optional(z.object({ id: z.string(), at: z.number() }));

const FollowUpSchema = z.object({
  ...z.omit(GuestMessageSchema, { key: true, word: true }).shape,
  said,
});

const StartSchema = z.object({
  ...z.omit(GuestChatSchema, { word: true }).shape,
  said,
  followUps: z.optional(z.array(FollowUpSchema)),
  linkedFrom: z.optional(LinkedFromSchema),
  owner: z.optional(z.object({ id: z.string(), username: z.string(), name: z.string() })),
  vm: z.optional(z.string()),
  startedAt: z.string(),
  error: z.optional(z.string()),
});

export type Start = z.infer<typeof StartSchema>;

export const startingTicket = (
  { key, chat, vm, origin, linkedFrom, run, startedAt, error }: Start,
  vmState: Ticket['vmState'],
): Ticket => ({
  key,
  source: 'local',
  kind: 'chat',
  summary: run?.title ?? chat.title ?? chatTitle(chat.content),
  description: chat.content,
  conversationId: key,
  mode: 'manual',
  status: error ? 'blocked' : 'running',
  stage: 'chat',
  stages: [],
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
  starting: { message: chat.content, ...(error ? { error } : {}) },
});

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
