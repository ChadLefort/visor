import { existsSync } from 'node:fs';

import { getLogger } from '@logtape/logtape';
import type { RexSessions } from '@visor/shared/rex';
import * as z from 'zod/mini';

import { openControl, type RexControl, RexError } from './control';
import { openData } from './data';
import { reachableSocket } from './socket';
import { type RexPart, rexStreamParser } from './stream';

const logger = getLogger(['visor', 'rex']);

const TERMINAL_CREATOR = 'com.superlogical.terminal';

const SessionListSchema = z.object({
  sessions: z.nullable(z.array(z.object({ session_id: z.string(), label: z.string() }))),
});

const BlockListSchema = z.object({
  blocks: z.nullable(
    z.array(
      z.object({
        block_id: z.nullable(z.string()),
        label: z.string(),
        creator_name: z.optional(z.string()),
        placement: z.string(),
      }),
    ),
  ),
});

const TicketSchema = z.object({ ticket: z.string() });
const AnySchema = z.unknown();

export type RexListener = {
  part: (part: RexPart) => void;
  /** The stream is over: the block closed, Rex went away, or it couldn't start. */
  ended: () => void;
};

const terminalsOf = async (control: RexControl, session: string) => {
  const { blocks } = await control.call(
    'session.list_blocks',
    { session_id: session },
    BlockListSchema,
  );

  return (blocks ?? []).flatMap(({ block_id, label, creator_name, placement }) =>
    block_id && creator_name === TERMINAL_CREATOR
      ? [{ id: block_id, label, placed: placement === 'placed' }]
      : [],
  );
};

const failure = (error: unknown) => (error instanceof RexError ? error.code : 'unreachable');

/** Streams a terminal to the listener until it ends or the returned function stops it. */
const followTerminal = (
  path: () => Promise<string>,
  session: string,
  block: string,
  listener: RexListener,
) => {
  const stops: (() => void)[] = [];
  let over = false;

  const stop = () => {
    for (const close of stops.splice(0)) close();
  };

  const end = () => {
    stop();

    if (!over) listener.ended();

    over = true;
  };

  const start = async () => {
    const socketPath = await path();
    const control = await openControl(socketPath);

    stops.push(control.close);
    await control.call('session.attach', { session_id: session }, AnySchema);

    const { ticket } = await control.call(
      'data.connect',
      {
        session_id: session,
        block_id: block,
        data_ref_id: 'terminal',
        subprotocol: 'rex.data.terminal.v1',
      },
      TicketSchema,
    );

    let parse: ((chunk: Uint8Array) => RexPart[]) | undefined;

    if (over) return stop();

    stops.push(
      openData(socketPath, ticket, {
        welcome: (nonce) => (parse = rexStreamParser(nonce)),
        bytes: (bytes) => {
          for (const part of parse?.(bytes) ?? []) listener.part(part);
        },
        closed: end,
      }),
    );
  };

  start().catch((error: unknown) => {
    logger.warn('A Rex terminal stream failed to start: {code}', { code: failure(error) });
    end();
  });

  return () => {
    over = true;
    stop();
  };
};

/**
 * The Rex server on Visor's own machine, for the phone: its sessions, a terminal's stream, and
 * typing into it. Each use opens its own connection to Rex and closes it after, so one viewer never
 * holds another's stream. With no socket, there's no Rex here.
 */
export const createRexBridge = (socket: string | undefined) => {
  let reachable: Promise<string> | undefined;

  const path = () => {
    if (!socket) throw new RexError('unavailable', "Rex isn't set up on this machine.");

    return (reachable ??= reachableSocket(socket));
  };

  const withControl = async <T>(use: (control: RexControl) => Promise<T>) => {
    const control = await openControl(await path());

    try {
      return await use(control);
    } finally {
      control.close();
    }
  };

  const listed = (control: RexControl) =>
    control.call('session.list', {}, SessionListSchema).then(({ sessions }) =>
      Promise.all(
        (sessions ?? []).map(async ({ session_id, label }) => {
          await control.call('session.attach', { session_id }, AnySchema);

          return { id: session_id, label, terminals: await terminalsOf(control, session_id) };
        }),
      ),
    );

  return {
    sessions: async (): Promise<RexSessions> => {
      if (!socket || !existsSync(socket)) return { available: false, sessions: [] };

      try {
        return { available: true, sessions: await withControl(listed) };
      } catch (error) {
        logger.warn("Rex's sessions couldn't be listed: {code}", { code: failure(error) });

        return { available: false, sessions: [] };
      }
    },
    follow: (session: string, block: string, listener: RexListener) =>
      followTerminal(path, session, block, listener),
    /** Types into a terminal as if on its keyboard. */
    write: (session: string, block: string, data: string) =>
      withControl(async (control) => {
        await control.call('session.attach', { session_id: session }, AnySchema);
        await control.call(
          'com.superlogical.terminal.write',
          { session_id: session, block_id: block, args: { data } },
          AnySchema,
        );
      }),
  };
};

export type RexBridge = ReturnType<typeof createRexBridge>;
