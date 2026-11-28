import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ServerWebSocket } from 'bun';

import { CONTROL, DATA, TERMINAL } from './protocol';

const SESSION = 'session:00000000-0000-4000-8000-000000000001';
const BLOCK = 'block:00000000-0000-4000-8000-000000000002';
const BESIDE = 'block:00000000-0000-4000-8000-000000000004';
const TAB = 'block:00000000-0000-4000-8000-000000000005';
const NEW = 'block:00000000-0000-4000-8000-000000000009';
const OTHER_SESSION = 'session:00000000-0000-4000-8000-000000000007';
const NEW_SESSION = 'session:00000000-0000-4000-8000-000000000008';
const TUNNEL = 'block:00000000-0000-4000-8000-000000000003';

const terminal = (block_id: string, label = 'shell') => ({
  block_id,
  label,
  creator_name: TERMINAL.creator,
});

const leaf = (block_id: string, rect: number[]) => ({ rect, block_id });

// Two tabs: a shell beside another at 70 and 30, with a tunnel that isn't a terminal, and one shell.
const VIEW = {
  session_id: SESSION,
  label: 'fixture',
  active_window_id: 'window:1',
  windows: [
    {
      window_id: 'window:1',
      label: 'code',
      focused_block_id: BLOCK,
      layers: [
        {
          kind: 'tiled',
          layout: {
            rect: [0, 0, 1, 1],
            split: {
              split_id: 'split:1',
              direction: 'horizontal',
              ratio: 0.7,
              before: leaf(BLOCK, [0, 0, 0.7, 1]),
              after: leaf(BESIDE, [0.7, 0, 0.3, 1]),
            },
          },
          blocks: [terminal(BLOCK), terminal(BESIDE, 'logs')],
        },
        {
          kind: 'floating',
          layout: leaf(TUNNEL, [0.1, 0.1, 0.8, 0.8]),
          blocks: [{ block_id: TUNNEL, label: 'tunnel', creator_name: 'com.superlogical.tunnel' }],
        },
      ],
    },
    {
      window_id: 'window:2',
      label: '',
      focused_block_id: TAB,
      layers: [{ kind: 'tiled', layout: leaf(TAB, [0, 0, 1, 1]), blocks: [terminal(TAB)] }],
    },
  ],
};

const NEW_VIEW = {
  session_id: NEW_SESSION,
  label: 'tidal-steppe',
  active_window_id: 'window:3',
  windows: [
    {
      window_id: 'window:3',
      label: 'Window 3',
      focused_block_id: NEW,
      layers: [{ kind: 'tiled', layout: leaf(NEW, [0, 0, 1, 1]), blocks: [terminal(NEW)] }],
    },
  ],
};

// Some of the owner's bindings, as client.keymap gives them, with the line each comes from.
const KEYMAP = {
  bindings: [
    { keys: ['cmd+n'], action: 'pane.split', args: { direction: 'right' }, source: 'init.lua:2' },
    {
      keys: ['ctrl+b', 'shift+\\'],
      action: 'pane.split',
      args: { direction: 'right' },
      source: 'init.lua:91',
    },
    {
      keys: ['ctrl+b', 'shift+5'],
      action: 'pane.split',
      args: { direction: 'right' },
      source: 'init.lua:93',
    },
    { keys: ['ctrl+b', 'x'], action: 'pane.close', source: 'init.lua:95' },
    { keys: ['cmd+g'], action: 'popup', args: { name: 'lazygit' }, source: 'init.lua:84' },
    { keys: ['='], action: 'pane.balance', source: 'init.lua:150', mode: 'resize' },
  ],
};

const TICKET = Buffer.alloc(DATA.ticketBytes, 7).toString('base64url');
const NONCE = 99n;

type Socket = ServerWebSocket<{ path: string; attached: Set<string> }>;

type StatusRecords = { id?: string; state: string }[];

/** A long scrollback, far past what a card reads, with each line numbered. */
const OUTPUT = Array.from(
  { length: 20_000 },
  (_, line) => `line ${line} of what the program printed`,
).join('\r\n');

const STATUSES = new Map<string, StatusRecords>([
  [BLOCK, [{ state: 'working' }]],
  [BESIDE, [{ state: 'blocked' }]],
  // A state a newer Rex may add.
  [TAB, [{ state: 'sleeping' }]],
]);

/** A request the fake Rex answered, for tests to check what the bridge asked of it. */
type Call = { method: string; payload: Record<string, unknown> };

const welcome = () => {
  const bytes = new Uint8Array(DATA.welcomeBytes);

  bytes[0] = DATA.welcome;
  new DataView(bytes.buffer).setBigUint64(DATA.nonceOffset, NONCE, true);

  return bytes;
};

type Statuses = { records: Map<string, StatusRecords>; lag: { ms: number } };

type Payload = {
  args?: { data?: string };
  action?: string;
  session_id?: string;
  block_id?: string;
};

type ForegroundOverride = {
  cwd?: string;
  home?: string;
  name?: string;
  argv0?: string;
  script?: string;
  pid?: number;
};

type FixtureState = {
  sparse: boolean;
  statuses: Statuses;
  processes: Record<string, ForegroundOverride>;
};

const respond = (
  written: string[],
  method: string,
  payload: Payload,
  { sparse, statuses, processes }: FixtureState,
) => {
  switch (method) {
    case 'session.list':
      return sparse ? {} : { sessions: [{ session_id: SESSION, label: 'fixture' }] };
    case 'session.view':
      return payload.session_id === NEW_SESSION ? NEW_VIEW : VIEW;
    case 'session.create':
      return sparse
        ? { session_id: NEW_SESSION }
        : {
            session_id: NEW_SESSION,
            initial_windows: [{ window_id: 'window:3', block_ids: [NEW] }],
          };
    case 'client.keymap':
      return KEYMAP;
    case TERMINAL.process: {
      const override = payload.block_id ? processes[payload.block_id] : undefined;

      if (override) {
        const { home, ...foreground } = override;

        return { foreground, ...(home ? { home } : {}) };
      }

      // The lone tab runs an agent CLI under node, which Rex names by its script.
      return payload.block_id === TAB
        ? {
            foreground: {
              cwd: '/work/visor',
              name: 'node',
              argv0: 'node',
              script: '/opt/homebrew/bin/gemini',
            },
          }
        : { foreground: { cwd: '/work/visor', argv0: '-zsh' } };
    }
    case TERMINAL.size:
      return {
        columns: 80,
        rows: 24,
        cell_width_px: 8,
        cell_height_px: 16,
        owner: null,
        desired: [],
      };
    case TERMINAL.format: {
      const max = (payload.args as { max_bytes?: number } | undefined)?.max_bytes ?? 0;

      return { content: OUTPUT.slice(0, max), id: 1, total: OUTPUT.length, eof: false };
    }
    case TERMINAL.blobRead: {
      const { offset = 0, max_bytes = 49_152 } = (payload.args ?? {}) as {
        offset?: number;
        max_bytes?: number;
      };

      const data = OUTPUT.slice(offset, offset + max_bytes);

      return { id: 1, data, total: OUTPUT.length, eof: offset + data.length >= OUTPUT.length };
    }
    case TERMINAL.programStatus:
      return { records: statuses.records.get(payload.block_id ?? '') ?? [] };
    case 'session.attach_all':
      return { sessions: [{ session_id: SESSION, label: 'fixture' }] };
    case TERMINAL.title:
      return payload.block_id === BESIDE ? { title: 'Tailing the build log' } : {};
    case 'session.new_split':
      return sparse ? { revision: 2 } : { block_ids: [NEW], split_ids: [], revision: 2 };
    case 'session.new_window':
      return sparse ? { revision: 2 } : { window_id: 'window:3', block_ids: [NEW], revision: 2 };
    case 'client.action':
      return payload.action === 'session_new_numbered'
        ? { client_actions: [{ action: 'session.select', args: { session_id: OTHER_SESSION } }] }
        : { client_actions: [] };
    case 'data.connect':
      return { ticket: TICKET, expires_in_ms: 60_000 };
    case TERMINAL.write:
      written.push(payload.args?.data ?? '');

      return { bytes_written: 1 };
    default:
      return {};
  }
};

type Recorded = {
  written: string[];
  calls: Call[];
  sparse: boolean;
  failing?: string;
  statuses: Statuses;
  processes: Record<string, ForegroundOverride>;
  watchers: Set<Socket>;
};

const control = (socket: Socket, raw: string, recorded: Recorded) => {
  const { written, calls, sparse, failing, statuses, processes, watchers } = recorded;
  const message = JSON.parse(raw);

  if (message.type === 'hello')
    return socket.send(
      JSON.stringify({ type: 'welcome', protocol: CONTROL.subprotocol, limits: {} }),
    );

  calls.push({ method: message.method, payload: message.payload });

  const { session_id } = message.payload ?? {};

  if (message.method === 'session.attach') socket.data.attached.add(session_id);

  if (message.method === 'session.attach_all') watchers.add(socket);

  if (message.method === failing)
    return socket.send(
      JSON.stringify({
        type: 'response',
        id: message.id,
        error: { code: 'internal', message: 'fixture failure' },
      }),
    );

  // Rex shows a session only to a connection attached to it.
  if (message.method === 'session.view' && !socket.data.attached.has(session_id))
    return socket.send(
      JSON.stringify({
        type: 'response',
        id: message.id,
        error: { code: 'conflict', message: 'stream is not attached to session' },
      }),
    );

  // Rex answers with what its state is as the call arrives, and a slow answer arrives late.
  const answer = JSON.stringify({
    type: 'response',
    id: message.id,
    seq: 0,
    payload: respond(written, message.method, message.payload, { sparse, statuses, processes }),
  });

  if (message.method === TERMINAL.programStatus && statuses.lag.ms)
    setTimeout(() => socket.send(answer), statuses.lag.ms);
  else socket.send(answer);
};

const data = (socket: Socket, raw: Uint8Array) => {
  if (raw[0] !== DATA.hello || Buffer.from(raw.subarray(1)).toString('base64url') !== TICKET)
    return socket.send(Uint8Array.from([DATA.reject, 0x01]));

  socket.send(welcome());
  socket.send(
    new TextEncoder().encode(
      `SNAPSHOT\x1b_rex1;${NONCE};{"type":"resize","cols":40,"rows":12}\x1b\\hello`,
    ),
  );
};

const blockEvent = (watchers: Set<Socket>, block: string, name: string) => {
  for (const watcher of watchers)
    watcher.send(
      JSON.stringify({
        type: 'event',
        seq: 1,
        payload: {
          type: 'session_event',
          payload: {
            session_id: SESSION,
            event: {
              type: 'block_event',
              payload: {
                block_id: block,
                creator_name: TERMINAL.creator,
                name,
                payload: { reason: 'report' },
              },
            },
          },
        },
      }),
    );
};

export const rexFixture = async ({
  sparse = false,
  failing,
  processes = {},
}: {
  sparse?: boolean;
  failing?: string;
  processes?: Record<string, ForegroundOverride>;
} = {}) => {
  const folder = await mkdtemp(join(tmpdir(), 'rex-fixture-'));
  const socket = join(folder, 'server.sock');
  const written: string[] = [];
  const calls: Call[] = [];
  const statuses: Statuses = { records: new Map(STATUSES), lag: { ms: 0 } };
  const watchers = new Set<Socket>();
  const controls = { opened: 0, open: new Set<object>() };

  const server = Bun.serve<{ path: string; attached: Set<string> }>({
    unix: socket,
    fetch: (request, bun) => {
      const path = new URL(request.url).pathname;
      const protocol = path === DATA.path ? DATA.subprotocol : CONTROL.subprotocol;

      return bun.upgrade(request, {
        data: { path, attached: new Set() },
        headers: { 'Sec-WebSocket-Protocol': protocol },
      })
        ? undefined
        : new Response('Upgrade Required', { status: 426 });
    },
    websocket: {
      message: (ws, raw) => {
        if (ws.data.path === DATA.path)
          data(ws, typeof raw === 'string' ? new TextEncoder().encode(raw) : new Uint8Array(raw));
        else
          control(ws, String(raw), {
            written,
            calls,
            sparse,
            failing,
            statuses,
            processes,
            watchers,
          });
      },
      open: (ws) => {
        if (ws.data.path === DATA.path) return;

        controls.opened += 1;
        controls.open.add(ws);
      },
      close: (ws) => {
        watchers.delete(ws);
        controls.open.delete(ws);
      },
    },
  });

  return {
    socket,
    session: SESSION,
    block: BLOCK,
    beside: BESIDE,
    tab: TAB,
    created: NEW,
    otherSession: OTHER_SESSION,
    newSession: NEW_SESSION,
    written,
    calls,
    controls: () => ({ opened: controls.opened, open: controls.open.size }),
    lagStatusBy: (ms: number) => {
      statuses.lag.ms = ms;
    },
    report: (block: string, records: StatusRecords) => {
      statuses.records.set(block, records);
      blockEvent(watchers, block, 'program_status_changed');
    },
    /** The pane now runs `foreground`, and Rex says something about the pane, as a new title. */
    runs: (block: string, foreground: ForegroundOverride) => {
      processes[block] = foreground;
      blockEvent(watchers, block, 'title_changed');
    },
    /** The calls to one method, in order. */
    called: (method: string) =>
      calls.filter((call) => call.method === method).map((call) => call.payload),
    [Symbol.asyncDispose]: async () => {
      await server.stop(true);
      await rm(folder, { recursive: true, force: true });
    },
  };
};
