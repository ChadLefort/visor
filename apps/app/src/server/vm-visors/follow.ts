import { ARCHIVED_KEYS_MAX } from '@visor/shared/chats/archive';
import { TicketSchema } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import { SSE_EVENTS } from '@visor/shared/streams/transport';
import * as z from 'zod/mini';

import { ANSWER_BYTES, answerOf, tooMuch } from './answers';
import type { VmChatList } from './chat-list';
import type { Guest } from './guest';
import { GUEST_ASKS_EVENT, GUEST_MEMORY_EVENT, GUEST_MODEL_CALLS_EVENT } from './guest-route';

const GuestDashboardSchema = z.object({
  tickets: z.array(TicketSchema),
  chats: z.optional(z.array(TicketSchema)),
});

const FOLLOWED = new Set<string>([
  SSE_EVENTS.dashboard,
  GUEST_MEMORY_EVENT,
  GUEST_ASKS_EVENT,
  GUEST_MODEL_CALLS_EVENT,
]);

const eventsOf = async function* (guest: Guest) {
  const response = await guest.request('/api/events', {
    headers: { Accept: 'text/event-stream' },
  });

  let event = '';
  let rest = '';

  for await (const text of (response.body ?? new ReadableStream()).pipeThrough(
    new TextDecoderStream(),
  )) {
    const [first = '', ...others] = text.split('\n');
    const lines = [`${rest}${first}`, ...others];

    rest = lines.pop() ?? '';

    if (rest.length > ANSWER_BYTES) throw tooMuch();

    for (const line of lines) {
      if (line.startsWith('event: ')) event = line.slice(7);
      else if (line.startsWith('data: ') && FOLLOWED.has(event)) {
        const data: unknown = JSON.parse(line.slice(6));

        yield { event, data };
      }
    }
  }
};

// oxlint-disable-next-line visor/comments -- the VM's dashboard keeps an archived chat for as long as it runs
/** A chat that left its VM's list while it still exists there: archived, and done running. */
const leftList = (chat: Ticket): Ticket => ({
  archivedAt: new Date().toISOString(),
  ...chat,
  ...(chat.status === 'running' ? { status: 'waiting' as const } : {}),
});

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

export const followVm = async (
  vm: string,
  guest: Guest,
  list: VmChatList,
  heard: { memory: (data: unknown) => Promise<void>; asks: () => void; modelCalls: () => void },
) => {
  // oxlint-disable-next-line visor/comments -- a chat that was started moments ago isn't on the VM's list yet
  let listed = new Set((await list.chatsIn(vm)).map(({ key }) => key));

  for await (const { event, data } of eventsOf(guest)) {
    if (event === GUEST_MEMORY_EVENT) {
      await heard.memory(data);
      continue;
    }

    if (event === GUEST_ASKS_EVENT) {
      heard.asks();
      continue;
    }

    if (event === GUEST_MODEL_CALLS_EVENT) {
      heard.modelCalls();
      continue;
    }

    const read = GuestDashboardSchema.safeParse(data);

    if (!read.success) continue;

    const tickets = conversationsOf(read.data);
    const now = new Set(tickets.map(({ key }) => key));
    const before = listed;
    const left = (await list.chatsIn(vm)).filter(({ key }) => before.has(key) && !now.has(key));
    const archived = await forgetRemoved(guest, list, left);

    listed = now;

    await list.keep(vm, [...tickets, ...archived.map(leftList)]);
  }
};
