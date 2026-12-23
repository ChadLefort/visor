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
const NOTES = 'block:00000000-0000-4000-8000-000000000006';

// oxlint-disable-next-line visor/comments
// GhosttyVT's ghostty_snapshot_encode_alloc of an 80 by 24 terminal at a prompt, so the phone can restore it.
export const FIXTURE_SNAPSHOT = Buffer.from(
  'R0hPU1RTTlABAAEAmQMAAGgDWg1QABgAAAAAAAAAAAAAABcAAABPAAAAAAEAIAAAAAEBAQEAAAAACAAEIgBkAAAAAAQiAGQAAAAABCIAZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQJwAAAAAAAP//////////AAEBAQEBAQEBAR0fIcxmZrW9aPDGdIGivrKUu4q+t8XIxmZmZtVOU7nKSufFR3qm2sOX2HDAserq6gAAAAAAXwAAhwAArwAA1wAA/wBfAABfXwBfhwBfrwBf1wBf/wCHAACHXwCHhwCHrwCH1wCH/wCvAACvXwCvhwCvrwCv1wCv/wDXAADXXwDXhwDXrwDX1wDX/wD/AAD/XwD/hwD/rwD/1wD//18AAF8AX18Ah18Ar18A118A/19fAF9fX19fh19fr19f119f/1+HAF+HX1+Hh1+Hr1+H11+H/1+vAF+vX1+vh1+vr1+v11+v/1/XAF/XX1/Xh1/Xr1/X11/X/1//AF//X1//h1//r1//11///4cAAIcAX4cAh4cAr4cA14cA/4dfAIdfX4dfh4dfr4df14df/4eHAIeHX4eHh4eHr4eH14eH/4evAIevX4evh4evr4ev14ev/4fXAIfXX4fXh4fXr4fX14fX/4f/AIf/X4f/h4f/r4f/14f//68AAK8AX68Ah68Ar68A168A/69fAK9fX69fh69fr69f169f/6+HAK+HX6+Hh6+Hr6+H16+H/6+vAK+vX6+vh6+vr6+v16+v/6/XAK/XX6/Xh6/Xr6/X16/X/6//AK//X6//h6//r6//16///9cAANcAX9cAh9cAr9cA19cA/9dfANdfX9dfh9dfr9df19df/9eHANeHX9eHh9eHr9eH19eH/9evANevX9evh9evr9ev19ev/9fXANfXX9fXh9fXr9fX19fX/9f/ANf/X9f/h9f/r9f/19f///8AAP8AX/8Ah/8Ar/8A1/8A//9fAP9fX/9fh/9fr/9f1/9f//+HAP+HX/+Hh/+Hr/+H1/+H//+vAP+vX/+vh/+vr/+v1/+v///XAP/XX//Xh//Xr//X1//X////AP//X///h///r///1////wgICBISEhwcHCYmJjAwMDo6OkRERE5OTlhYWGJiYmxsbHZ2doCAgIqKipSUlJ6enqioqLKysry8vMbGxtDQ0Nra2uTk5O7u7gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACADYAAAAk+JeZAAABAAAAAAAAAAAAEAABAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAAAAAAAAAAAwCaAAAArBKyy1AAGAAAAAAAgADAAAAgAAAACAAAACoATGFzdCBsb2dpbjogRnJpIERlYyAgNSAwOToxNDowMiBvbiB0dHlzMDAxABAAY2hlbGxAYXRsYXMgfiAlIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHAAAAAAAngGPRBQAAAAAA5CDvCgQABgAAAKERil4AAAAAAAAGAAAAAAA+61M+',
  'base64',
);

const terminal = (block_id: string, label = 'shell') => ({
  block_id,
  label,
  creator_name: TERMINAL.creator,
});

const leaf = (block_id: string, rect: number[]) => ({ rect, block_id });

type View = {
  revision: number;
  session_id: string;
  label: string;
  active_window_id: string;
  windows: { window_id: string; label: string; focused_block_id: string; layers: object[] }[];
};

const VIEW: View = {
  revision: 1,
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
              after: {
                rect: [0.7, 0, 0.3, 1],
                split: {
                  split_id: 'split:2',
                  direction: 'vertical',
                  ratio: 0.5,
                  before: leaf(BESIDE, [0.7, 0, 0.3, 0.5]),
                  after: leaf(NOTES, [0.7, 0.5, 0.3, 0.5]),
                },
              },
            },
          },
          blocks: [
            terminal(BLOCK),
            terminal(BESIDE, 'logs'),
            { block_id: NOTES, label: 'notes', creator_name: 'com.superlogical.notes' },
          ],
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
      layers: [
        {
          kind: 'tiled',
          layout: leaf(TAB, [0, 0, 1, 1]),
          blocks: [terminal(TAB, `Block ${TAB.slice(-8)}`)],
        },
      ],
    },
  ],
};

const NEW_VIEW = {
  revision: 1,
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

const ticket = (byte: number) => Buffer.alloc(DATA.ticketBytes, byte).toString('base64url');
const TICKET = ticket(7);
const NONCE = 99n;

type SocketData = {
  path: string;
  attached: Set<string>;
  everywhere: boolean;
  block?: string;
  stop?: () => void;
};

/** A terminal that keeps printing. It hands over what it has printed, then the rest as it comes. */
export type Play = (show: (text: string) => void) => () => void;

type Typed = (block: string, data: string) => void;

type Sized = (block: string, size: Size) => void;

/** A tall terminal on the left and two on the right, in the only window of a session. */
export const threeTerminals = (
  session: string,
  window: string,
  names: readonly [string, string, string],
) => ({
  blocks: [BLOCK, BESIDE, NOTES] as const,
  view: {
    revision: 1,
    session_id: SESSION,
    label: session,
    active_window_id: 'window:1',
    windows: [
      {
        window_id: 'window:1',
        label: window,
        focused_block_id: BLOCK,
        layers: [
          {
            kind: 'tiled',
            layout: {
              rect: [0, 0, 1, 1],
              split: {
                split_id: 'split:1',
                direction: 'horizontal',
                ratio: 0.65,
                before: leaf(BLOCK, [0, 0, 0.65, 1]),
                after: {
                  rect: [0.65, 0, 0.35, 1],
                  split: {
                    split_id: 'split:2',
                    direction: 'vertical',
                    ratio: 0.6,
                    before: leaf(BESIDE, [0.65, 0, 0.35, 0.6]),
                    after: leaf(NOTES, [0.65, 0.6, 0.35, 0.4]),
                  },
                },
              },
            },
            blocks: [
              terminal(BLOCK, names[0]),
              terminal(BESIDE, names[1]),
              terminal(NOTES, names[2]),
            ],
          },
        ],
      },
    ],
  } satisfies View,
});

// Each playing terminal has a ticket of its own, which tells its stream apart.
const ticketFor = (plays: Record<string, Play>, block = '') =>
  block in plays ? ticket(8 + Object.keys(plays).indexOf(block)) : TICKET;

type Order = { sessions: string[]; windows: string[]; revision: number };

class Refusal extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

// oxlint-disable-next-line visor/comments
// Rex places an item before the one named, or at the end when none is.
const placed = (order: string[], id: string, before: string | undefined, missing: string) => {
  if (id === before) throw new Refusal('bad_request', 'It can’t go before itself.');

  if (!order.includes(id) || (before !== undefined && !order.includes(before))) {
    throw new Refusal(missing, `${missing}: ${id}`);
  }

  const rest = order.filter((each) => each !== id);

  rest.splice(before === undefined ? rest.length : rest.indexOf(before), 0, id);
  order.splice(0, order.length, ...rest);
};

// oxlint-disable-next-line visor/comments
// Rex runs these only for a connection attached to the session, or to every session.
const ATTACHED = new Set(['session.view', 'session.move', 'session.move_window']);

type Socket = ServerWebSocket<SocketData>;

type StatusRecords = { id?: string; state: string; kind?: string; msg?: string }[];

const OUTPUT = Array.from(
  { length: 20_000 },
  (_, line) => `line ${line} of what the program printed`,
).join('\r\n');

const STATUSES = new Map<string, StatusRecords>([
  [BLOCK, [{ state: 'working' }]],
  [BESIDE, [{ state: 'blocked', kind: 'permission', msg: 'Run the build script?' }]],
  [TAB, [{ state: 'sleeping' }]],
]);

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
  before_session_id?: string;
  window_id?: string;
  before_window_id?: string;
};

type Output = string | ((written: readonly string[]) => string);

type ForegroundOverride = {
  cwd?: string;
  home?: string;
  name?: string;
  argv0?: string;
  script?: string;
  pid?: number;
};

type Size = { columns: number; rows: number };

type SizeOf = (block?: string) => Size;

type FixtureState = {
  neverEnds: boolean;
  sparse: boolean;
  output: string;
  sizeOf: SizeOf;
  statuses: Statuses;
  processes: Record<string, ForegroundOverride>;
  titles: Record<string, string>;
  order: Order;
  view: View;
  plays: Record<string, Play>;
};

const respond = (
  written: string[],
  method: string,
  payload: Payload,
  {
    neverEnds,
    sparse,
    output,
    sizeOf,
    statuses,
    processes,
    titles,
    order,
    view,
    plays,
  }: FixtureState,
) => {
  switch (method) {
    case 'session.view':
      return payload.session_id === NEW_SESSION
        ? NEW_VIEW
        : {
            ...view,
            revision: order.revision,
            windows: order.windows.flatMap((id) => view.windows.filter((w) => w.window_id === id)),
          };
    case 'session.move':
      placed(
        order.sessions,
        payload.session_id ?? '',
        payload.before_session_id,
        'session_not_found',
      );

      return {};
    case 'session.move_window':
      placed(order.windows, payload.window_id ?? '', payload.before_window_id, 'not_found');
      order.revision += 1;

      return { revision: order.revision };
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
        ...sizeOf(payload.block_id),
        cell_width_px: 8,
        cell_height_px: 16,
        owner: null,
        desired: [],
      };
    case TERMINAL.format: {
      const max = (payload.args as { max_bytes?: number } | undefined)?.max_bytes ?? 0;

      return { content: output.slice(0, max), id: 1, total: output.length, eof: false };
    }
    case TERMINAL.blobRead: {
      const { offset = 0, max_bytes = 49_152 } = (payload.args ?? {}) as {
        offset?: number;
        max_bytes?: number;
      };

      if (neverEnds) return { id: 1, data: 'x', total: output.length, eof: false };

      const data = output.slice(offset, offset + max_bytes);

      return { id: 1, data, total: output.length, eof: offset + data.length >= output.length };
    }
    case TERMINAL.resize: {
      const { columns, rows } = (payload.args ?? {}) as { columns: number; rows: number };

      Object.assign(sizeOf(payload.block_id), { columns, rows });

      return {};
    }
    case TERMINAL.programStatus:
      return { records: statuses.records.get(payload.block_id ?? '') ?? [] };
    case 'session.attach_all':
      return sparse
        ? { sessions: null }
        : {
            sessions: order.sessions.map((id) => ({
              session_id: id,
              label: (id === NEW_SESSION ? NEW_VIEW : view).label,
            })),
          };
    case TERMINAL.title: {
      const title = titles[payload.block_id ?? ''];

      return title ? { title } : {};
    }
    case 'session.new_split':
      return sparse ? { revision: 2 } : { block_ids: [NEW], split_ids: [], revision: 2 };
    case 'session.new_window':
      return sparse ? { revision: 2 } : { window_id: 'window:3', block_ids: [NEW], revision: 2 };
    case 'client.action':
      return payload.action === 'session_new_numbered'
        ? { client_actions: [{ action: 'session.select', args: { session_id: OTHER_SESSION } }] }
        : { client_actions: [] };
    case 'data.connect':
      return { ticket: ticketFor(plays, payload.block_id), expires_in_ms: 60_000 };
    case TERMINAL.write:
      written.push(payload.args?.data ?? '');

      return { bytes_written: 1 };
    default:
      return {};
  }
};

type Recorded = {
  neverEnds: boolean;
  written: string[];
  calls: Call[];
  sparse: boolean;
  output: Output;
  sizeOf: SizeOf;
  failing?: string;
  silent?: string;
  statuses: Statuses;
  processes: Record<string, ForegroundOverride>;
  titles: Record<string, string>;
  watchers: Set<Socket>;
  streams: Set<Socket>;
  order: Order;
  view: View;
  plays: Record<string, Play>;
  typed?: Typed;
  sized?: Sized;
};

const control = (socket: Socket, raw: string, recorded: Recorded) => {
  const {
    neverEnds,
    written,
    calls,
    sparse,
    output,
    sizeOf,
    failing,
    silent,
    statuses,
    processes,
    titles,
    watchers,
    streams,
    order,
    view,
    plays,
  } = recorded;

  const message = JSON.parse(raw);

  if (message.type === 'hello') {
    return socket.send(
      JSON.stringify({ type: 'welcome', protocol: CONTROL.subprotocol, limits: {} }),
    );
  }

  calls.push({ method: message.method, payload: message.payload });

  if (message.method === TERMINAL.write) {
    recorded.typed?.(message.payload.block_id, message.payload.args.data);
  }

  const { session_id } = message.payload ?? {};

  if (message.method === 'session.attach') socket.data.attached.add(session_id);

  if (message.method === 'session.attach_all') {
    socket.data.everywhere = true;

    if (message.payload.event_scope === 'all') watchers.add(socket);
  }

  if (message.method === silent) return;

  if (message.method === failing) {
    return socket.send(
      JSON.stringify({
        type: 'response',
        id: message.id,
        error: { code: 'internal', message: 'fixture failure' },
      }),
    );
  }

  // oxlint-disable-next-line visor/comments
  // Rex shows a session only to a connection attached to it, or to every session.
  if (
    ATTACHED.has(message.method) &&
    !socket.data.everywhere &&
    !socket.data.attached.has(session_id)
  ) {
    return socket.send(
      JSON.stringify({
        type: 'response',
        id: message.id,
        error: { code: 'conflict', message: 'stream is not attached to session' },
      }),
    );
  }

  // Rex answers with what its state is as the call arrives, and a slow answer arrives late.
  let payload: unknown;

  try {
    payload = respond(written, message.method, message.payload, {
      neverEnds,
      sparse,
      output: typeof output === 'function' ? output(written) : output,
      sizeOf,
      statuses,
      processes,
      titles,
      order,
      view,
      plays,
    });
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;

    return socket.send(
      JSON.stringify({
        type: 'response',
        id: message.id,
        error: { code: error.code, message: error.message },
      }),
    );
  }

  const answer = JSON.stringify({ type: 'response', id: message.id, seq: 0, payload });

  if (message.method === TERMINAL.resize) {
    for (const stream of streams) {
      if (stream.data.block === message.payload.block_id) {
        stream.send(resized(sizeOf(message.payload.block_id)));
      }
    }

    recorded.sized?.(message.payload.block_id, sizeOf(message.payload.block_id));
  }

  if (message.method === 'session.move') {
    serverEvent(watchers, 'session_moved', {
      session_id,
      before_session_id: message.payload.before_session_id ?? null,
    });
  }

  if (message.method === 'session.move_window') {
    sessionEvent(watchers, {
      type: 'session_view_changed',
      payload: { revision: order.revision },
    });
  }

  if (message.method === TERMINAL.programStatus && statuses.lag.ms) {
    setTimeout(() => socket.send(answer), statuses.lag.ms);
  } else socket.send(answer);
};

const resized = ({ columns, rows }: Size) =>
  new TextEncoder().encode(
    `\u001b_rex1;${NONCE};{"type":"resize","cols":${columns},"rows":${rows}}\u001b\\`,
  );

const CLEAR = '\u001b[H\u001b[2J\u001b[3J';

const played = (socket: Socket, raw: Uint8Array, { plays, sizeOf, streams }: Recorded) => {
  const given = Buffer.from(raw.subarray(1)).toString('base64url');
  const [block, play] = Object.entries(plays).find(([id]) => ticketFor(plays, id) === given) ?? [];

  if (raw[0] !== DATA.hello || !block || !play) return false;

  socket.data.block = block;
  streams.add(socket);
  socket.send(welcome());
  socket.send(
    Buffer.concat([FIXTURE_SNAPSHOT, resized(sizeOf(block)), new TextEncoder().encode(CLEAR)]),
  );
  socket.data.stop = play((text) => socket.send(new TextEncoder().encode(text)));

  return true;
};

const data = (socket: Socket, raw: Uint8Array) => {
  if (raw[0] !== DATA.hello || Buffer.from(raw.subarray(1)).toString('base64url') !== TICKET) {
    return socket.send(Uint8Array.from([DATA.reject, 0x01]));
  }

  socket.send(welcome());
  socket.send(
    Buffer.concat([
      FIXTURE_SNAPSHOT,
      new TextEncoder().encode(
        `\u001b_rex1;${NONCE};{"type":"resize","cols":40,"rows":12}\u001b\\hello`,
      ),
    ]),
  );
};

const sessionEvent = (watchers: Set<Socket>, event: { type: string; payload: unknown }) => {
  for (const watcher of watchers) {
    watcher.send(
      JSON.stringify({
        type: 'event',
        seq: 1,
        payload: { type: 'session_event', payload: { session_id: SESSION, event } },
      }),
    );
  }
};

const blockEvent = (watchers: Set<Socket>, block: string, name: string, payload: object) =>
  sessionEvent(watchers, {
    type: 'block_event',
    payload: { block_id: block, creator_name: TERMINAL.creator, name, payload },
  });

const serverEvent = (watchers: Set<Socket>, type: string, payload: object) => {
  for (const watcher of watchers) {
    watcher.send(JSON.stringify({ type: 'event', seq: 1, payload: { type, payload } }));
  }
};

export const rexFixture = async ({
  neverEnds = false,
  sparse = false,
  output = OUTPUT,
  failing,
  silent,
  processes = {},
  titles = { [BESIDE]: 'Tailing the build log' },
  twoSessions = false,
  view = VIEW,
  plays = {},
  typed,
  sized,
  within = tmpdir(),
  statuses: reported = Object.fromEntries(STATUSES),
}: {
  within?: string;
  statuses?: Record<string, StatusRecords>;
  view?: View;
  plays?: Record<string, Play>;
  typed?: Typed;
  sized?: Sized;
  twoSessions?: boolean;
  neverEnds?: boolean;
  sparse?: boolean;
  output?: Output;
  failing?: string;
  silent?: string;
  processes?: Record<string, ForegroundOverride>;
  titles?: Record<string, string>;
} = {}) => {
  const directory = await mkdtemp(join(within, 'rex-fixture-'));
  const socket = join(directory, 'server.sock');
  const written: string[] = [];
  const calls: Call[] = [];

  const statuses: Statuses = {
    records: new Map(Object.entries(reported)),
    lag: { ms: 0 },
  };

  const watchers = new Set<Socket>();
  const streams = new Set<Socket>();
  const controls = { opened: 0, open: new Set<object>() };
  const sizes = new Map<string, Size>();

  const sizeOf = (block = '') => {
    const known = sizes.get(block) ?? { columns: 80, rows: 24 };

    sizes.set(block, known);

    return known;
  };

  const order: Order = {
    sessions: twoSessions ? [SESSION, NEW_SESSION] : [SESSION],
    windows: view.windows.map((window) => window.window_id),
    revision: view.revision,
  };

  const recorded: Recorded = {
    neverEnds,
    written,
    calls,
    sparse,
    output,
    sizeOf,
    failing,
    silent,
    statuses,
    processes,
    titles,
    watchers,
    streams,
    order,
    view,
    plays,
    typed,
    sized,
  };

  const server = Bun.serve<SocketData>({
    unix: socket,
    fetch: (request, bun) => {
      const path = new URL(request.url).pathname;
      const protocol = path === DATA.path ? DATA.subprotocol : CONTROL.subprotocol;

      return bun.upgrade(request, {
        data: { path, attached: new Set(), everywhere: false },
        headers: { 'Sec-WebSocket-Protocol': protocol },
      })
        ? undefined
        : new Response('Upgrade Required', { status: 426 });
    },
    websocket: {
      message: (ws, raw) => {
        if (ws.data.path === DATA.path) {
          const bytes =
            typeof raw === 'string' ? new TextEncoder().encode(raw) : new Uint8Array(raw);

          if (!played(ws, bytes, recorded)) data(ws, bytes);
        } else control(ws, String(raw), recorded);
      },
      open: (ws) => {
        if (ws.data.path === DATA.path) return;

        controls.opened += 1;
        controls.open.add(ws);
      },
      close: (ws) => {
        ws.data.stop?.();
        streams.delete(ws);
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
    notes: NOTES,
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
      blockEvent(watchers, block, 'program_status_changed', { reason: 'report' });
    },
    closes: (block: string) => {
      statuses.records.delete(block);
      sessionEvent(watchers, { type: 'block_closed', payload: { block_id: block } });
    },
    runs: (block: string, foreground: ForegroundOverride) => {
      processes[block] = foreground;
      blockEvent(watchers, block, 'process_changed', { generation: 2, foreground });
    },
    retitles: (block: string, title: string) => {
      titles[block] = title;
      blockEvent(watchers, block, 'title_changed', { title });
    },
    viewChanged: (revision: number) =>
      sessionEvent(watchers, { type: 'session_view_changed', payload: { revision } }),
    sessionCreated: () =>
      serverEvent(watchers, 'session_created', {
        session: { session_id: NEW_SESSION, label: 'tidal-steppe' },
      }),
    called: (method: string) =>
      calls.filter((call) => call.method === method).map((call) => call.payload),
    [Symbol.asyncDispose]: async () => {
      await server.stop(true);
      await rm(directory, { recursive: true, force: true });
    },
  };
};
