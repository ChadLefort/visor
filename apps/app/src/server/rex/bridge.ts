import { existsSync } from 'node:fs';
import { basename } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { rexPaneKey } from '@visor/shared/rex/rex';
import type { RexActionResult, RexScreen, RexSessions, RexStatus } from '@visor/shared/rex/rex';
import { chatHarnessForProgram } from '@visor/shared/terminal/terminal-chat';
import type { TerminalSize } from '@visor/shared/terminal/terminals';
import * as z from 'zod/mini';

import { createSerial } from '~/server/runtime/serialize';
import type { AgentLaunch } from '~/server/terminals/agents';

import { createSession, newAgent, ProcessSchema, runAction, typeInto } from './actions';
import type { StandardRexAction } from './actions';
import { AnySchema, callTerminal, openControl, RexError, rexFailure } from './control';
import type { RexControl } from './control';
import { openData } from './data';
import { KeymapSchema, ownerKeys } from './keys';
import { DATA, TERMINAL } from './protocol';
import { reachableSocket, removeReachableSocket, watchSocket } from './socket';
import { followStatuses, statusOf } from './status';
import { rexStreamParser } from './stream';
import type { RexPart } from './stream';
import { ViewSchema, windowsOf } from './view';

const logger = getLogger(['visor', 'rex']);

const SessionListSchema = z.object({
  sessions: z.optional(
    z.nullable(z.array(z.object({ session_id: z.string(), label: z.string() }))),
  ),
});

const TicketSchema = z.object({ ticket: z.string() });

const TitleSchema = z.object({ title: z.optional(z.nullable(z.string())) });

const SizeSchema = z.object({ columns: z.int(), rows: z.int() });

const FormatSchema = z.object({
  content: z.string(),
  id: z.optional(z.int()),
  total: z.optional(z.int()),
});

const BLOB_PART_BYTES = 960 * 1024;

const BlobSchema = z.object({
  data: z.string().check(z.maxLength(2 * BLOB_PART_BYTES)),
  eof: z.boolean(),
});

const ServerStatusSchema = z.object({
  host_id: z.optional(z.nullable(z.string())),
});

const HOST_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const HostsSchema = z.object({
  hosts: z.optional(
    z.nullable(
      z.array(
        z.object({
          id: z.string(),
          label: z.optional(z.nullable(z.string())),
          icon: z.optional(z.nullable(z.string())),
          endpoints: z.optional(z.nullable(z.array(z.string()))),
        }),
      ),
    ),
  ),
});

export type RexHostEntry = NonNullable<z.infer<typeof HostsSchema>['hosts']>[number];

const SCREEN_TAIL_BYTES = 128 * 1024;
const SCREEN_CELL_BYTES = 8;

const MAX_SCREEN_BYTES = 16 * 1024 * 1024;
const MAX_SCREEN_READS = 64;

// Rex only formats scrollback together with the visible screen, so read the trailing chunk from the first full line.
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

  const from = Math.max(
    start.total -
      Math.min(
        Math.max(SCREEN_TAIL_BYTES, size.columns * size.rows * SCREEN_CELL_BYTES),
        MAX_SCREEN_BYTES,
      ),
    0,
  );

  let offset = from;
  let tail = '';

  for (let reads = 0; reads < MAX_SCREEN_READS && offset - from < MAX_SCREEN_BYTES; reads++) {
    const part = await callTerminal(
      control,
      TERMINAL.blobRead,
      terminal,
      { id: start.id, offset, max_bytes: BLOB_PART_BYTES },
      BlobSchema,
    );

    tail += part.data;
    offset += Buffer.byteLength(part.data);

    if (part.eof || !part.data) break;
  }

  return { ...size, vt: from ? tail.slice(tail.indexOf('\n') + 1) : tail };
};

const UNAVAILABLE: RexSessions = { available: false, sessions: [], keys: {}, popups: [] };

type RexListener = {
  part: (part: RexPart) => void;
  ended: () => void;
};

export type RexStatusListener = {
  status: (block: string, status: RexStatus, session: string) => void;
  program?: (block: string, session: string) => void;
  ended: () => void;
};

export type RexPaneInfo = {
  title: string;
  program: string;
  cwd?: string;
  home?: string;
  pid?: number;
  status: RexStatus;
};

const DEFAULT_PANE_LABEL = 'shell';

const SHELL_PROGRAMS = new Set([
  'sh',
  'bash',
  'zsh',
  'fish',
  'dash',
  'ash',
  'csh',
  'tcsh',
  'ksh',
  'nu',
  'elvish',
  'pwsh',
]);

const trimTrailingSlash = (path: string) => (path.length > 1 ? path.replace(/\/+$/, '') : path);

const directoryName = (cwd?: string, home?: string) => {
  if (!cwd) return '';

  const trimmed = trimTrailingSlash(cwd);

  if (home && trimmed === trimTrailingSlash(home)) return '~';

  return basename(trimmed) || trimmed;
};

const paneLabel = (
  blockLabel: string,
  info: Pick<RexPaneInfo, 'title' | 'program' | 'cwd' | 'home'>,
) => {
  if (blockLabel && blockLabel !== DEFAULT_PANE_LABEL) return blockLabel;

  if (info.title) return info.title;

  const directory = directoryName(info.cwd, info.home);

  if (info.program && !SHELL_PROGRAMS.has(info.program)) {
    return directory ? `${info.program} · ${directory}` : info.program;
  }

  return directory || info.program || blockLabel;
};

// Prefer script over argv0/name so node-run CLIs read as themselves; strip leading '-' from login shells.
const processOf = (control: RexControl, session: string, block: string) =>
  callTerminal(control, TERMINAL.process, { session, block }, {}, ProcessSchema).then(
    ({ foreground, home }) => ({
      program: basename(foreground?.script ?? foreground?.argv0 ?? foreground?.name ?? '').replace(
        /^-/,
        '',
      ),
      cwd: foreground?.cwd,
      home: home ?? undefined,
      pid: foreground?.pid,
    }),
    () => ({ program: '', cwd: undefined, home: undefined, pid: undefined }),
  );

const detailsOf = async (
  control: RexControl,
  session: string,
  block: string,
): Promise<RexPaneInfo> => {
  const [title, processInfo, status] = await Promise.all([
    callTerminal(control, TERMINAL.title, { session, block }, {}, TitleSchema).then(
      ({ title }) => title?.trim() ?? '',
      () => '',
    ),
    processOf(control, session, block),
    statusOf(control, session, block),
  ]);

  return {
    title,
    program: processInfo.program,
    ...(processInfo.cwd ? { cwd: processInfo.cwd } : {}),
    ...(processInfo.home ? { home: processInfo.home } : {}),
    ...(processInfo.pid !== undefined ? { pid: processInfo.pid } : {}),
    status,
  };
};

const MAX_SESSIONS = 64;
const MAX_WINDOWS = 64;
const MAX_PANES = 512;

const viewOf = async (
  control: RexControl,
  { session_id, label }: { session_id: string; label: string },
) => {
  await control.attach(session_id);

  const view = await control.call('session.view', { session_id }, ViewSchema);

  return {
    id: session_id,
    label,
    active: view.active_window_id ?? null,
    windows: windowsOf(view).slice(0, MAX_WINDOWS),
  };
};

type SessionView = Awaited<ReturnType<typeof viewOf>>;

const withinPanes = (views: SessionView[]) => {
  let left = MAX_PANES;

  return views.map((view) => ({
    ...view,
    windows: view.windows.map((window) => {
      const panes = window.panes.slice(0, Math.max(left, 0));

      left -= panes.length;

      return { ...window, panes };
    }),
  }));
};

const listSessions = async (control: RexControl) => {
  const { sessions } = await control.call('session.list', {}, SessionListSchema);

  const keymap = await control.call('client.keymap', {}, KeymapSchema).catch((error: unknown) => {
    logger.warn("Rex's keymap couldn't be read, so its keys aren't shown: {code}", {
      code: rexFailure(error).code,
    });

    return { bindings: [] };
  });

  const views = await Promise.all(
    (sessions ?? []).slice(0, MAX_SESSIONS).map((session) => viewOf(control, session)),
  );

  const read = await Promise.all(
    withinPanes(views).map(async (view) => ({
      ...view,
      windows: await Promise.all(
        view.windows.map(async (window) => ({
          ...window,
          panes: await Promise.all(
            window.panes.map(async (pane) => {
              const details = await detailsOf(control, view.id, pane.id);

              return {
                ...pane,
                paneKey: rexPaneKey(view.id, pane.id),
                label: paneLabel(pane.label, details),
                program: details.program,
                chatHarness: chatHarnessForProgram(details.program),
                status: details.status,
              };
            }),
          ),
        })),
      ),
    })),
  );

  return { sessions: read, ...ownerKeys(keymap) };
};

const hostIdOf = (control: RexControl) =>
  control.call('server.status', {}, ServerStatusSchema).then(
    ({ host_id }) => (host_id && HOST_ID.test(host_id) ? { hostId: host_id } : {}),
    () => ({}),
  );

// oxlint-disable-next-line visor/comments
// Claude Code's full-screen mode keeps no scrollback, and the chat view reads replies off the screen.
const CHAT_SIZE: TerminalSize = { cols: 120, rows: 400 };

// Each size the phone asks for claims the pane on the stream's control socket, so it takes the pane
// back from a client that claimed it since: Rex resizes a pane only for its owner, and restores the
// Mac's size when the stream disconnects.
const phoneSize = (session: string, block: string, chatting: () => boolean) => {
  const serial = createSerial();
  let control: RexControl | undefined;
  let wanted: TerminalSize | undefined;

  const fit = async () => {
    const size = chatting() ? CHAT_SIZE : wanted;

    if (!control || !size) return;

    await control.call(
      'session.own_block',
      { session_id: session, block_ids: [block], mode: 'take' },
      AnySchema,
    );
    await callTerminal(
      control,
      TERMINAL.resize,
      { session, block },
      { columns: size.cols, rows: size.rows },
      AnySchema,
    );
  };

  const fitting = () =>
    serial(fit).catch((error: unknown) => {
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
    refit: () => void fitting(),
  };
};

const followTerminal = (
  path: () => Promise<string>,
  session: string,
  block: string,
  listener: RexListener,
  chatting: () => boolean,
) => {
  const stops: (() => void)[] = [];
  const size = phoneSize(session, block, chatting);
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
    refit: size.refit,
  };
};

const watchStatuses = (path: () => Promise<string>, listener: RexStatusListener) => {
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

    await followStatuses(opened, listener, end, async (session, block) =>
      opened ? (await processOf(opened, session, block)).program : '',
    );
  };

  start().catch((error: unknown) => {
    logger.warn('Rex statuses could not be followed: {code}', { code: rexFailure(error).code });
    end();
  });

  return stop;
};

const followedPanes = (path: () => Promise<string>) => {
  const following = new Map<string, ReturnType<typeof followTerminal>[]>();
  const chats = new Map<string, number>();
  const latest = (key: string) => following.get(key)?.at(-1);

  return {
    follow: (session: string, block: string, listener: RexListener) => {
      const key = `${session} ${block}`;
      const followed = followTerminal(path, session, block, listener, () => chats.has(key));

      following.set(key, [...(following.get(key) ?? []), followed]);

      return () => {
        followed.stop();

        const rest = following.get(key)?.filter((other) => other !== followed) ?? [];

        if (rest.length) following.set(key, rest);
        else following.delete(key);
      };
    },
    fit: (session: string, block: string, size: TerminalSize) =>
      latest(`${session} ${block}`)?.fit(size),
    openChat: (session: string, block: string) => {
      const key = `${session} ${block}`;
      const previous = chats.get(key) ?? 0;

      chats.set(key, previous + 1);

      if (previous === 0) latest(key)?.refit();

      return () => {
        const left = (chats.get(key) ?? 1) - 1;

        if (left) {
          chats.set(key, left);

          return;
        }

        chats.delete(key);
        latest(key)?.refit();
      };
    },
    stopAll: () => {
      for (const streams of following.values()) for (const stream of streams) stream.stop();

      following.clear();
    },
  };
};

export const createRexBridge = (socket: string | undefined) => {
  let reachable: Promise<string> | undefined;

  const path = () => {
    if (!socket) throw new RexError('unavailable', "Rex isn't set up on this machine.");

    reachable ??= reachableSocket(socket).catch((error: unknown) => {
      reachable = undefined;

      throw error;
    });

    return reachable;
  };

  const panes = followedPanes(path);

  const withControl = async <T>(use: (control: RexControl) => Promise<T>, session?: string) => {
    const control = await openControl(await path(), session);

    try {
      return await use(control);
    } finally {
      control.close();
    }
  };

  return {
    hasSocket: () => Boolean(socket && existsSync(socket)),
    watchSocket: (appeared: () => void) => watchSocket(socket, appeared),
    sessions: async (): Promise<RexSessions> => {
      if (!socket || !existsSync(socket)) return UNAVAILABLE;

      try {
        return {
          available: true,
          ...(await withControl(async (control) => ({
            ...(await listSessions(control)),
            ...(await hostIdOf(control)),
          }))),
        };
      } catch (error) {
        logger.warn("Rex's sessions couldn't be listed: {code}", { code: rexFailure(error).code });

        return UNAVAILABLE;
      }
    },
    hosts: async () => {
      if (!socket || !existsSync(socket)) return [];

      const { hosts } = await withControl((control) => control.call('hosts.list', {}, HostsSchema));

      return hosts ?? [];
    },
    follow: panes.follow,
    watch: (listener: RexStatusListener) => watchStatuses(path, listener),
    fit: panes.fit,
    openChat: panes.openChat,
    create: (launch?: AgentLaunch): Promise<RexActionResult> =>
      withControl((control) => createSession(control, launch)),
    newAgent: (
      session: string,
      block: string | undefined,
      launch: AgentLaunch,
    ): Promise<RexActionResult> =>
      withControl((control) => newAgent(control, session, block, launch), session),
    act: (session: string, action: StandardRexAction): Promise<RexActionResult> =>
      withControl((control) => runAction(control, session, action), session),
    write: (session: string, block: string, data: string) =>
      withControl((control) => typeInto({ control, session }, block, data), session),
    screen: (session: string, block: string) =>
      withControl((control) => screenOf(control, session, block), session),
    paneInfo: (session: string, block: string): Promise<RexPaneInfo> =>
      withControl((control) => detailsOf(control, session, block), session),
    close: async () => {
      panes.stopAll();

      const pending = reachable;

      reachable = undefined;

      if (!socket || !pending) return;

      const resolved = await pending.catch(() => undefined);

      if (resolved) await removeReachableSocket(socket, resolved);
    },
  };
};

export type RexBridge = ReturnType<typeof createRexBridge>;
