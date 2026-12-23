import type { Ticket } from '@visor/shared/chats/ticket';
import type { Message } from '@visor/shared/chats/transcript';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import { RequestError } from '@visor/shared/responses';
import { SSE_EVENTS } from '@visor/shared/streams/transport';
import * as z from 'zod/mini';

import type { ApplicationOptions } from '~/server/runtime/options';
import { defaultSettings } from '~/server/settings/settings';

import type { Guest } from './guest';
import { GUEST_CHATS_PATH, GUEST_MESSAGES_PATH } from './guest-route';

const StartedSchema = z.object({
  key: z.string(),
  chat: z.object({ content: z.string(), folder: z.optional(z.string()) }),
});

const createEvents = () => {
  const events = new TransformStream<Uint8Array, Uint8Array>();
  const writer = events.writable.getWriter();

  return {
    stream: events.readable,
    tell: (event: string, data: unknown) =>
      writer.write(Buffer.from(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)),
    close: () => writer.close().catch(() => undefined),
  };
};

export const createFakeVm = (folder: string) => {
  const chats = new Map<string, Ticket>();
  const messages = new Map<string, Message[]>();
  const asks = new Map<string, string[]>();
  const sent: { path: string; body: unknown }[] = [];
  const watchers = new Set<() => void>();
  const state = { running: true, gone: false, refuses: '', opened: 0 };
  let events = createEvents();
  let leave = () => {};
  let turns = 0;

  const list = () => events.tell(SSE_EVENTS.dashboard, { tickets: [], chats: [...chats.values()] });

  const change = async (key: string, to: Partial<Ticket>) => {
    const chat = chats.get(key);

    if (!chat) throw new Error(`${key} isn't in the VM.`);

    const { completion: _completion, ended: _ended, question: _question, ...kept } = chat;

    chats.set(key, { ...kept, ...to });
    await list();
  };

  const begin = (body: unknown) => {
    const { key, chat } = z.parse(StartedSchema, body);

    const started: Ticket = {
      ...generalTicket,
      key,
      kind: 'chat',
      summary: chat.content,
      status: 'running',
      ...(chat.folder ? { repository: chat.folder } : {}),
    };

    chats.set(key, started);
    messages.set(key, [{ id: 'brief', role: 'user', text: chat.content }]);

    return Response.json(started);
  };

  const answer = async (path: string, body: unknown) => {
    if (path === '/api/events') return new Response(events.stream);

    if (path === '/api/settings') {
      return Response.json({ settings: defaultSettings(), revision: 1, sharing: false });
    }

    if (path.startsWith('/api/conversations/exist')) {
      const asked = new URL(path, 'http://vm').searchParams.getAll('keys');

      return Response.json({ keys: asked.filter((key) => chats.has(key)) });
    }

    if (path === GUEST_CHATS_PATH) {
      return state.refuses ? Response.json({ error: state.refuses }, { status: 400 }) : begin(body);
    }

    if (path === GUEST_MESSAGES_PATH) {
      const { key, requestId, content } = z.parse(
        z.object({ key: z.string(), requestId: z.string(), content: z.string() }),
        body,
      );

      asks.set(key, [...(asks.get(key) ?? []), requestId]);
      messages.set(key, [
        ...(messages.get(key) ?? []),
        { id: requestId, role: 'user', text: content },
      ]);

      await change(key, { status: 'running' });

      return Response.json({ sent: true });
    }

    const shown = [...chats.values()].find(({ key }) => path.includes(key));

    return Response.json(
      shown ? { ticket: shown, messages: messages.get(shown.key) ?? [] } : { ok: true },
    );
  };

  const request: Guest['request'] = async (path, init) => {
    const text = init?.body ? await new Response(init.body).text() : '';
    const body: unknown = text ? JSON.parse(text) : undefined;

    sent.push({ path, body });

    return answer(path, body);
  };

  const outside: NonNullable<ApplicationOptions['vmVisors']> = {
    vms: async () =>
      state.gone
        ? []
        : [
            {
              name: 'devvm-fixture',
              folder,
              running: state.running,
              clone: true,
              network: 'internet',
              image: 'base',
              desktop: false,
            },
          ],
    publish: async () => undefined,
    watch: (changed) => ({
      start: () => void watchers.add(changed),
      close: () => void watchers.delete(changed),
    }),
    open: async (_folder, { starts }) => {
      if (state.gone) throw new RequestError('not-found', 'That VM is gone.');

      if (!state.running && !starts) throw new RequestError('vm-stopped', 'This VM is stopped.');

      const { promise: exited, resolve } = Promise.withResolvers<number>();

      state.running = true;
      state.opened += 1;
      events = createEvents();
      leave = () => resolve(0);

      return { request, exited, close: leave };
    },
  };

  const looked = () => {
    for (const changed of watchers) changed();
  };

  const stop = async () => {
    state.running = false;
    leave();
    await events.close();
    looked();
  };

  return {
    folder,
    outside,
    state,
    stop,
    posted: (path: string) => sent.filter((each) => each.path === path).map(({ body }) => body),
    says: async (key: string, message: Omit<Message, 'id'>, to: Partial<Ticket> = {}) => {
      const said = messages.get(key) ?? [];

      turns += 1;

      const ended = { id: String(turns), at: new Date(turns * 1000).toISOString() };
      const { status = 'waiting' } = to;

      messages.set(key, [...said, { ...message, id: `said-${said.length + 1}` }]);
      await change(key, {
        status,
        ended,
        heard: asks.get(key) ?? [],
        asks: asks.get(key) ?? [],
        ...(status === 'waiting' ? { completion: ended } : {}),
        ...to,
      });
    },
    forget: async (key: string) => {
      chats.delete(key);
      await list();
    },
    remove: async () => {
      state.gone = true;
      await stop();
    },
  };
};

export type FakeVm = ReturnType<typeof createFakeVm>;
