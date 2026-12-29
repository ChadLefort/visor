import type { RequestError } from '@visor/shared/responses';
import { SSE_EVENTS } from '@visor/shared/streams/transport';
import type { Context } from 'hono';
import * as z from 'zod/mini';

import type { ApiEnv } from './middleware.server';
import { json, ownedEventStream } from './response.server';
import type { StreamHooks } from './response.server';

// oxlint-disable-next-line visor/comments -- LiveStream drops an SSE stream that sends no named event for 15 seconds
const PING = `event: ${SSE_EVENTS.ping}\ndata:\n\n`;

type SessionHost = { session: string };

export const admitsSessionHost = (
  hosts: ReadonlyMap<string, SessionHost>,
  id: string,
  session: string,
  limit: number,
) => {
  const before = hosts.get(id);

  return before ? before.session === session : hosts.size < limit;
};

export const ownedSessionHost = <T extends SessionHost>(
  hosts: ReadonlyMap<string, T>,
  id: string,
  session: string,
  missing: () => RequestError,
) => {
  const host = hosts.get(id);

  if (!host || host.session !== session) throw missing();

  return host;
};

type EventHosts<Command> = {
  admits: (id: string, session: string) => boolean;
  open: (host: {
    id: string;
    session: string;
    end: () => void;
    send: (command: Command) => boolean;
  }) => () => void;
};

export const hostEventStream = <Command>(
  c: Context<ApiEnv>,
  hooks: StreamHooks,
  options: {
    hosts: EventHosts<Command>;
    schema: z.ZodMiniType<{ host: string }>;
    event: string;
    backlog: number;
    invalid: string;
    full: string;
  },
) => {
  const asked = z.safeParse(options.schema, c.req.query());

  if (!asked.success) return json(400, { error: options.invalid });

  const { host } = asked.data;
  const session = c.var.session.sessionId;

  if (!options.hosts.admits(host, session)) return json(409, { error: options.full });

  return ownedEventStream(c.req.raw, hooks, { backlog: options.backlog, ping: PING }, (events) => {
    const stop = options.hosts.open({
      id: host,
      session,
      end: events.close,
      send: (command) => {
        events.send(options.event, JSON.stringify(command));

        return !events.closed();
      },
    });

    events.write(PING);

    return stop;
  });
};
