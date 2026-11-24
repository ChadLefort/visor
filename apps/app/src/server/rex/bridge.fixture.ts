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

// A session just made, with the one shell it started with.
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

/** A request the fake Rex answered, for tests to check what the bridge asked of it. */
type Call = { method: string; payload: Record<string, unknown> };

const welcome = () => {
  const bytes = new Uint8Array(DATA.welcomeBytes);

  bytes[0] = DATA.welcome;
  new DataView(bytes.buffer).setBigUint64(DATA.nonceOffset, NONCE, true);

  return bytes;
};

type Payload = {
  args?: { data?: string };
  action?: string;
  session_id?: string;
  block_id?: string;
};

/**
 * `sparse` answers as a Rex server may: with no sessions and the keys it can leave out left out, like
 * the new blocks' ids.
 */
const respond = (written: string[], method: string, payload: Payload, sparse: boolean) => {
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
    case TERMINAL.process:
      return { foreground: { cwd: '/work/visor', argv0: '-zsh' } };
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

type Recorded = { written: string[]; calls: Call[]; sparse: boolean; failing?: string };

const control = (socket: Socket, raw: string, { written, calls, sparse, failing }: Recorded) => {
  const message = JSON.parse(raw);

  if (message.type === 'hello')
    return socket.send(
      JSON.stringify({ type: 'welcome', protocol: CONTROL.subprotocol, limits: {} }),
    );

  calls.push({ method: message.method, payload: message.payload });

  const { session_id } = message.payload ?? {};

  if (message.method === 'session.attach') socket.data.attached.add(session_id);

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

  socket.send(
    JSON.stringify({
      type: 'response',
      id: message.id,
      seq: 0,
      payload: respond(written, message.method, message.payload, sparse),
    }),
  );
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

/**
 * A stand-in Rex server on a temporary socket: one session with one shell that prints hello.
 * `failing` names a method it refuses.
 */
export const rexFixture = async ({
  sparse = false,
  failing,
}: { sparse?: boolean; failing?: string } = {}) => {
  const folder = await mkdtemp(join(tmpdir(), 'rex-fixture-'));
  const socket = join(folder, 'server.sock');
  const written: string[] = [];
  const calls: Call[] = [];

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
        else control(ws, String(raw), { written, calls, sparse, failing });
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
    /** The calls to one method, in order. */
    called: (method: string) =>
      calls.filter((call) => call.method === method).map((call) => call.payload),
    [Symbol.asyncDispose]: async () => {
      await server.stop(true);
      await rm(folder, { recursive: true, force: true });
    },
  };
};
