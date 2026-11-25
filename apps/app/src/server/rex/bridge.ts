import { existsSync } from 'node:fs';
import { basename } from 'node:path';

import { getLogger } from '@logtape/logtape';
import type {
  RexAction,
  RexActionResult,
  RexScreen,
  RexSessions,
  RexStatus,
} from '@visor/shared/rex';
import type { TerminalSize } from '@visor/shared/terminals';
import * as z from 'zod/mini';

import type { AgentLaunch } from '@/server/terminals/agents';

import { createSession, runAction, typeInto } from './actions';
import {
  AnySchema,
  callTerminal,
  openControl,
  type RexControl,
  RexError,
  rexFailure,
} from './control';
import { openData } from './data';
import { KeymapSchema, ownerKeys } from './keys';
import { DATA, TERMINAL } from './protocol';
import { reachableSocket } from './socket';
import { followStatuses, statusOf } from './status';
import { type RexPart, rexStreamParser } from './stream';
import { ViewSchema, windowsOf } from './view';

const logger = getLogger(['visor', 'rex']);

const SessionListSchema = z.object({
  sessions: z.optional(
    z.nullable(z.array(z.object({ session_id: z.string(), label: z.string() }))),
  ),
});

const TicketSchema = z.object({ ticket: z.string() });

const TitleSchema = z.object({ title: z.optional(z.nullable(z.string())) });

const ProcessSchema = z.object({
  foreground: z.optional(z.nullable(z.object({ argv0: z.optional(z.string()) }))),
});

const SizeSchema = z.object({ columns: z.int(), rows: z.int() });

const FormatSchema = z.object({
  content: z.string(),
  id: z.optional(z.int()),
  total: z.optional(z.int()),
});

const BlobSchema = z.object({ data: z.string(), eof: z.boolean() });

// Many screens' worth even of Claude Code's styled lines, and small beside a long scrollback.
const SCREEN_TAIL_BYTES = 128 * 1024;

/**
 * A pane's size and the end of its output, for a card that shows its screen. Rex can only format
 * the scrollback along with the screen, so it keeps the whole output for a moment and this reads
 * the end of it, from the first line that starts there.
 */
const screenOf = async (
  control: RexControl,
  session: string,
  block: string,
): Promise<RexScreen> => {
  const terminal = { session, block };

  const [size, start] = await Promise.all([
    callTerminal(control, TERMINAL.size, terminal, {}, SizeSchema),
    callTerminal(
      control,
      TERMINAL.format,
      terminal,
      { format: 'vt', max_bytes: SCREEN_TAIL_BYTES },
      FormatSchema,
    ),
  ]);

  if (start.id === undefined || start.total === undefined) return { ...size, vt: start.content };

  let offset = Math.max(start.total - SCREEN_TAIL_BYTES, 0);
  let tail = '';

  for (;;) {
    const part = await callTerminal(
      control,
      TERMINAL.blobRead,
      terminal,
      { id: start.id, offset, max_bytes: 960 * 1024 },
      BlobSchema,
    );

    tail += part.data;
    offset += Buffer.byteLength(part.data);

    if (part.eof || !part.data) break;
  }

  return { ...size, vt: tail.slice(tail.indexOf('\n') + 1) };
};

const UNAVAILABLE: RexSessions = { available: false, sessions: [], keys: {}, popups: [] };

export type RexListener = {
  part: (part: RexPart) => void;
  /** The stream is over: the block closed, Rex went away, or it couldn't start. */
  ended: () => void;
};

export type RexStatusListener = {
  status: (block: string, status: RexStatus) => void;
  /** Rex went away or couldn't be reached, so the phone should look again. */
  ended: () => void;
};

/**
 * What a pane shows as Rex's own tabs do: the title its program set, and the program in front, like
 * `claude` or `nvim`, for its icon. A login shell's argv0 starts with a dash. An older Rex without
 * these methods gives neither.
 */
const detailsOf = async (control: RexControl, session: string, block: string) => {
  const [title, program, status] = await Promise.all([
    callTerminal(control, TERMINAL.title, { session, block }, {}, TitleSchema).then(
      ({ title }) => title?.trim() ?? '',
      () => '',
    ),
    callTerminal(control, TERMINAL.process, { session, block }, {}, ProcessSchema).then(
      ({ foreground }) => basename(foreground?.argv0 ?? '').replace(/^-/, ''),
      () => '',
    ),
    statusOf(control, session, block),
  ]);

  return { title, program, status };
};

/** Every session with its tabs and panes, and the owner's keys from their config. */
const listSessions = async (control: RexControl) => {
  const { sessions } = await control.call('session.list', {}, SessionListSchema);

  const keymap = await control.call('client.keymap', {}, KeymapSchema).catch((error: unknown) => {
    logger.warn("Rex's keymap couldn't be read, so its keys aren't shown: {code}", {
      code: rexFailure(error).code,
    });

    return { bindings: [] };
  });

  const read = await Promise.all(
    (sessions ?? []).map(async ({ session_id, label }) => {
      await control.attach(session_id);

      const view = await control.call('session.view', { session_id }, ViewSchema);

      return {
        id: session_id,
        label,
        active: view.active_window_id ?? null,
        windows: await Promise.all(
          windowsOf(view).map(async (window) => ({
            ...window,
            panes: await Promise.all(
              window.panes.map(async (pane) => {
                const { title, program, status } = await detailsOf(control, session_id, pane.id);

                return { ...pane, label: title || pane.label, program, status };
              }),
            ),
          })),
        ),
      };
    }),
  );

  return { sessions: read, ...ownerKeys(keymap) };
};

/**
 * Sizes a terminal to the phone through a stream's own connection: the first size takes it from the
 * Mac, as Rex lets the client in front of it do, and Rex gives it back at the Mac's size when that
 * connection closes. A later one only resizes, so a Mac that takes it back keeps it.
 */
const phoneSize = (session: string, block: string) => {
  let control: RexControl | undefined;
  let wanted: TerminalSize | undefined;
  let taken = false;

  const fit = async () => {
    if (!control || !wanted) return;

    if (!taken) {
      taken = true;
      await control.call(
        'session.own_block',
        { session_id: session, block_ids: [block], mode: 'take' },
        AnySchema,
      );
    }

    await callTerminal(
      control,
      TERMINAL.resize,
      { session, block },
      { columns: wanted.cols, rows: wanted.rows },
      AnySchema,
    );
  };

  const fitting = () =>
    fit().catch((error: unknown) => {
      logger.warn("A Rex terminal couldn't take the phone's size: {code}", {
        code: rexFailure(error).code,
      });
    });

  return {
    connected: (opened: RexControl) => {
      control = opened;
      void fitting();
    },
    fit: (size: TerminalSize) => {
      wanted = size;
      void fitting();
    },
  };
};

/** Streams a terminal to the listener until it ends or `stop` does, sized by `fit`. */
const followTerminal = (
  path: () => Promise<string>,
  session: string,
  block: string,
  listener: RexListener,
) => {
  const stops: (() => void)[] = [];
  const size = phoneSize(session, block);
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
    const opened = await openControl(socketPath, session);

    stops.push(opened.close);
    size.connected(opened);

    const { ticket } = await opened.call(
      'data.connect',
      {
        session_id: session,
        block_id: block,
        data_ref_id: DATA.ref,
        subprotocol: DATA.subprotocol,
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
    logger.warn('A Rex terminal stream failed to start: {code}', { code: rexFailure(error).code });
    end();
  });

  return {
    stop: () => {
      over = true;
      stop();
    },
    fit: size.fit,
  };
};

/**
 * The Rex server on Visor's own machine, for the phone: its sessions, a terminal's stream, and
 * typing into it. Each use opens its own connection to Rex and closes it after, so one viewer never
 * holds another's stream. With no socket, there's no Rex here.
 */
export const createRexBridge = (socket: string | undefined) => {
  let reachable: Promise<string> | undefined;
  // Each terminal's streams, newest last, for the phone's size to reach the one it's reading.
  const following = new Map<string, ReturnType<typeof followTerminal>[]>();

  const path = () => {
    if (!socket) throw new RexError('unavailable', "Rex isn't set up on this machine.");

    reachable ??= reachableSocket(socket).catch((error: unknown) => {
      reachable = undefined;

      throw error;
    });

    return reachable;
  };

  const withControl = async <T>(use: (control: RexControl) => Promise<T>, session?: string) => {
    const control = await openControl(await path(), session);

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
        logger.warn("Rex's sessions couldn't be listed: {code}", { code: rexFailure(error).code });

        return UNAVAILABLE;
      }
    },
    follow: (session: string, block: string, listener: RexListener) => {
      const key = `${session} ${block}`;
      const followed = followTerminal(path, session, block, listener);

      following.set(key, [...(following.get(key) ?? []), followed]);

      return () => {
        followed.stop();

        const rest = following.get(key)?.filter((other) => other !== followed) ?? [];

        if (rest.length) following.set(key, rest);
        else following.delete(key);
      };
    },
    /** Tells the listener each pane's status as its program changes it, until the returned function runs. */
    watch: (listener: RexStatusListener) => {
      let opened: RexControl | undefined;
      let over = false;

      const stop = () => {
        over = true;
        opened?.close();
      };

      const end = () => {
        if (!over) listener.ended();

        stop();
      };

      const start = async () => {
        opened = await openControl(await path());

        if (over) return stop();

        await followStatuses(opened, listener.status, end);
      };

      start().catch((error: unknown) => {
        logger.warn('Rex statuses could not be followed: {code}', { code: rexFailure(error).code });
        end();
      });

      return stop;
    },
    /** Sizes a terminal to the phone reading it, the newest stream of it. */
    fit: (session: string, block: string, size: TerminalSize) =>
      following.get(`${session} ${block}`)?.at(-1)?.fit(size),
    create: (launch?: AgentLaunch): Promise<RexActionResult> =>
      withControl((control) => createSession(control, launch)),
    /** Does what one of the owner's Rex keys does, and says which pane to show after. */
    act: (session: string, action: RexAction, launch?: AgentLaunch): Promise<RexActionResult> =>
      withControl((control) => runAction(control, session, action, launch), session),
    /** Types into a terminal as if on its keyboard. */
    write: (session: string, block: string, data: string) =>
      withControl((control) => typeInto({ control, session }, block, data), session),
    screen: (session: string, block: string) =>
      withControl((control) => screenOf(control, session, block), session),
  };
};

export type RexBridge = ReturnType<typeof createRexBridge>;
