import { tryParse } from '@visor/shared/try-parse';
import * as z from 'zod/mini';

import type { TERMINAL } from './protocol';
import { API_REVISION, CLIENT, CONTROL } from './protocol';

const WELCOME_MS = 5000;

const CALL_MS = 30_000;

const MAX_MESSAGE_CHARACTERS = 16 * 1024 * 1024;

export class RexError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const rexFailure = (error: unknown) =>
  error instanceof RexError
    ? { code: error.code, message: error.message }
    : { code: 'unreachable', message: "Rex didn't answer." };

export const AnySchema = z.unknown();

const MessageSchema = z.object({
  type: z.string(),
  id: z.optional(z.string()),
  protocol: z.optional(z.string()),
  payload: z.optional(z.unknown()),
  error: z.optional(z.nullable(z.object({ code: z.string(), message: z.string() }))),
});

type Pending = { resolve: (payload: unknown) => void; reject: (error: Error) => void };

type Listener = { event: (event: unknown) => void; closed: () => void };

export type RexControl = {
  call: <T>(method: string, payload: unknown, schema: z.ZodMiniType<T>) => Promise<T>;
  attach: (session: string) => Promise<unknown>;
  listen: (listener: Listener) => void;
  close: () => void;
};

export const callTerminal = <T>(
  control: RexControl,
  method: (typeof TERMINAL)[
    'process' | 'title' | 'programStatus' | 'size' | 'format' | 'blobRead' | 'write' | 'resize'],
  { session, block }: { session: string; block: string },
  args: object,
  schema: z.ZodMiniType<T>,
) => control.call(method, { session_id: session, block_id: block, args }, schema);

const settle = (pending: Map<string, Pending>, message: z.infer<typeof MessageSchema>) => {
  const waiting = message.id === undefined ? undefined : pending.get(message.id);

  if (!waiting || message.id === undefined) return;

  pending.delete(message.id);

  if (message.error) waiting.reject(new RexError(message.error.code, message.error.message));
  else waiting.resolve(message.payload);
};

const connectionClosed = () => new RexError('closed', 'Rex closed the connection.');

const failAll = (pending: Map<string, Pending>, error: Error) => {
  for (const waiting of pending.values()) waiting.reject(error);

  pending.clear();
};

const callOver = (ws: WebSocket, pending: Map<string, Pending>): RexControl['call'] => {
  let next = 0;

  return (method, payload, schema) =>
    new Promise((settled, failed) => {
      if (ws.readyState !== WebSocket.OPEN) {
        failed(connectionClosed());

        return;
      }

      const id = String(++next);

      const deadline = setTimeout(() => {
        pending.delete(id);
        failed(new RexError('timeout', "Rex didn't answer."));
        ws.close();
      }, CALL_MS);

      pending.set(id, {
        // An answer that doesn't fit fails this call; thrown from the socket's handler, it
        // would take the whole backend down.
        resolve: (value) => {
          clearTimeout(deadline);

          const answer = schema.safeParse(value);

          if (answer.success) settled(answer.data);
          else failed(new RexError('unexpected', "Rex's answer isn't one Visor understands."));
        },
        reject: (error) => {
          clearTimeout(deadline);
          failed(error);
        },
      });
      ws.send(JSON.stringify({ type: 'request', id, method, payload }));
    });
};

const connect = (socket: string) =>
  new Promise<RexControl>((resolve, reject) => {
    const ws = new WebSocket(`ws+unix://${socket}:${CONTROL.path}`, [CONTROL.subprotocol]);
    const pending = new Map<string, Pending>();
    let listener: Listener | undefined;

    const control: RexControl = {
      call: callOver(ws, pending),
      attach: (session) => control.call('session.attach', { session_id: session }, AnySchema),
      listen: (reader) => {
        listener = reader;
      },
      close: () => ws.close(1000),
    };

    const timer = setTimeout(() => {
      ws.close();
      reject(new RexError('timeout', "Rex didn't answer."));
    }, WELCOME_MS);

    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ type: 'hello', api_revision: API_REVISION, client: CLIENT }));
    });
    ws.addEventListener('message', (event) => {
      if (String(event.data).length > MAX_MESSAGE_CHARACTERS) return ws.close();

      const message = MessageSchema.safeParse(
        tryParse((): unknown => JSON.parse(String(event.data))),
      );

      if (!message.success) return;

      if (message.data.type === 'welcome') {
        clearTimeout(timer);
        resolve(control);
      } else if (message.data.type === 'response') settle(pending, message.data);
      else if (message.data.type === 'event') listener?.event(message.data.payload);
    });
    ws.addEventListener('close', () => {
      clearTimeout(timer);

      const closed = connectionClosed();

      failAll(pending, closed);
      listener?.closed();
      reject(closed);
    });
  });

export const openControl = async (socket: string, session?: string) => {
  const control = await connect(socket);

  if (!session) return control;

  try {
    await control.attach(session);
  } catch (error) {
    control.close();

    throw error;
  }

  return control;
};
