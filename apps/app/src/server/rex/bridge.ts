import { existsSync } from 'node:fs';

import { getLogger } from '@logtape/logtape';
import type { RexAction, RexActionResult, RexSessions } from '@visor/shared/rex';
import * as z from 'zod/mini';

import { type Launch, runAction } from './actions';
import { openControl, type RexControl, RexError } from './control';
import { openData } from './data';
import { KeymapSchema, ownerKeys } from './keys';
import { reachableSocket } from './socket';
import { type RexPart, rexStreamParser } from './stream';
import { ViewSchema, windowsOf } from './view';

const logger = getLogger(['visor', 'rex']);

const SessionListSchema = z.object({
  sessions: z.nullable(z.array(z.object({ session_id: z.string(), label: z.string() }))),
});

const TicketSchema = z.object({ ticket: z.string() });
const AnySchema = z.unknown();

const UNAVAILABLE: RexSessions = { available: false, sessions: [], keys: {}, popups: [] };

export type RexListener = {
  part: (part: RexPart) => void;
  /** The stream is over: the block closed, Rex went away, or it couldn't start. */
  ended: () => void;
};

const failure = (error: unknown) => (error instanceof RexError ? error.code : 'unreachable');

/** Every session with its tabs and panes, and the owner's keys from their config. */
const listSessions = async (control: RexControl) => {
  const { sessions } = await control.call('session.list', {}, SessionListSchema);

  const keymap = await control
    .call('client.keymap', {}, KeymapSchema)
    .catch(() => ({ bindings: [] }));

  const read = await Promise.all(
    (sessions ?? []).map(async ({ session_id, label }) => {
      await control.call('session.attach', { session_id }, AnySchema);

      const view = await control.call('session.view', { session_id }, ViewSchema);

      return {
        id: session_id,
        label,
        active: view.active_window_id ?? null,
        windows: windowsOf(view),
      };
    }),
  );

  return { sessions: read, ...ownerKeys(keymap) };
};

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

  return {
    sessions: async (): Promise<RexSessions> => {
      if (!socket || !existsSync(socket)) return UNAVAILABLE;

      try {
        return { available: true, ...(await withControl(listSessions)) };
      } catch (error) {
        logger.warn("Rex's sessions couldn't be listed: {code}", { code: failure(error) });

        return UNAVAILABLE;
      }
    },
    follow: (session: string, block: string, listener: RexListener) =>
      followTerminal(path, session, block, listener),
    /** Does what one of the owner's Rex keys does, and says which pane to show after. */
    act: (session: string, action: RexAction, launch?: Launch): Promise<RexActionResult> =>
      withControl((control) => runAction(control, session, action, launch)),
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
