import { ARCHIVED_KEYS_MAX } from '@visor/shared/chats/archive';
import { TicketSchema } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import { SSE_EVENTS } from '@visor/shared/streams/transport';
import * as z from 'zod/mini';

import { answerOf } from './answers';
import type { VmChatList } from './chat-list';
import type { Guest } from './guest';

const GuestDashboardSchema = z.object({
  tickets: z.array(TicketSchema),
  chats: z.optional(z.array(TicketSchema)),
});

const listsOf = async function* (guest: Guest) {
  const response = await guest.request('/api/events', {
    headers: { Accept: 'text/event-stream' },
  });

  let event = '';
  let rest = '';

  for await (const text of (response.body ?? new ReadableStream()).pipeThrough(
    new TextDecoderStream(),
  )) {
    const lines = `${rest}${text}`.split('\n');

    rest = lines.pop() ?? '';

    for (const line of lines) {
      if (line.startsWith('event: ')) event = line.slice(7);
      else if (line.startsWith('data: ') && event === SSE_EVENTS.dashboard) {
        const read = GuestDashboardSchema.safeParse(JSON.parse(line.slice(6)));

        if (read.success) yield conversationsOf(read.data);
      }
    }
  }
};

const ExistSchema = z.object({ keys: z.array(z.string()) });

export const forgetRemoved = async (guest: Guest, list: VmChatList, chats: readonly Ticket[]) => {
  const there = new Set<string>();

  for (let start = 0; start < chats.length; start += ARCHIVED_KEYS_MAX) {
    const asked = chats.slice(start, start + ARCHIVED_KEYS_MAX).map(({ key }) => ['keys', key]);

    const answer = await answerOf(
      await guest.request(`/api/conversations/exist?${new URLSearchParams(asked)}`),
    );

    for (const key of z.parse(ExistSchema, answer).keys) there.add(key);
  }

  await list.forget(chats.flatMap(({ key }) => (there.has(key) ? [] : [key])));

  return chats.filter(({ key }) => there.has(key));
};

export const followChats = async (vm: string, guest: Guest, list: VmChatList) => {
  // oxlint-disable-next-line visor/comments -- a chat that was started moments ago isn't on the VM's list yet
  let listed = new Set((await list.chatsIn(vm)).map(({ key }) => key));

  for await (const tickets of listsOf(guest)) {
    const now = new Set(tickets.map(({ key }) => key));
    const before = listed;
    const left = (await list.chatsIn(vm)).filter(({ key }) => before.has(key) && !now.has(key));
    const archived = await forgetRemoved(guest, list, left);

    listed = now;

    await list.keep(vm, [
      ...tickets,
      ...archived.map((ticket) => ({ archivedAt: new Date().toISOString(), ...ticket })),
    ]);
  }
};
