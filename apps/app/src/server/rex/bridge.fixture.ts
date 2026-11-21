import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ServerWebSocket } from 'bun';

const SESSION = 'session:00000000-0000-4000-8000-000000000001';
const BLOCK = 'block:00000000-0000-4000-8000-000000000002';
const TICKET = Buffer.alloc(16, 7).toString('base64url');
const NONCE = 99n;

type Socket = ServerWebSocket<{ path: string }>;

const welcome = () => {
  const bytes = new Uint8Array(32);

  bytes[0] = 0x81;
  new DataView(bytes.buffer).setBigUint64(24, NONCE, true);

  return bytes;
};

const respond = (written: string[], method: string, payload: { args?: { data?: string } }) => {
  switch (method) {
    case 'session.list':
      return { sessions: [{ session_id: SESSION, label: 'fixture' }] };
    case 'session.list_blocks':
      return {
        blocks: [
          {
            block_id: BLOCK,
            label: 'shell',
            creator_name: 'com.superlogical.terminal',
            placement: 'placed',
          },
          {
            block_id: 'block:00000000-0000-4000-8000-000000000003',
            label: 'tunnel',
            creator_name: 'com.superlogical.tunnel',
            placement: 'detached',
          },
        ],
      };
    case 'data.connect':
      return { ticket: TICKET, expires_in_ms: 60_000 };
    case 'com.superlogical.terminal.write':
      written.push(payload.args?.data ?? '');

      return { bytes_written: 1 };
    default:
      return {};
  }
};

const control = (socket: Socket, raw: string, written: string[]) => {
  const message = JSON.parse(raw);

  if (message.type === 'hello')
    return socket.send(JSON.stringify({ type: 'welcome', protocol: 'rex.control.v1', limits: {} }));

  socket.send(
    JSON.stringify({
      type: 'response',
      id: message.id,
      seq: 0,
      payload: respond(written, message.method, message.payload),
    }),
  );
};

const data = (socket: Socket, raw: Uint8Array) => {
  if (raw[0] !== 0x01 || Buffer.from(raw.subarray(1)).toString('base64url') !== TICKET)
    return socket.send(Uint8Array.from([0x82, 0x01]));

  socket.send(welcome());
  socket.send(
    new TextEncoder().encode(
      `SNAPSHOT\x1b_rex1;${NONCE};{"type":"resize","cols":40,"rows":12}\x1b\\hello`,
    ),
  );
};

/** A stand-in Rex server on a temporary socket: one session with one shell that prints hello. */
export const rexFixture = async () => {
  const folder = await mkdtemp(join(tmpdir(), 'rex-fixture-'));
  const socket = join(folder, 'server.sock');
  const written: string[] = [];

  const server = Bun.serve<{ path: string }>({
    unix: socket,
    fetch: (request, bun) => {
      const path = new URL(request.url).pathname;
      const protocol = path === '/api/data' ? 'rex.data.terminal.v1' : 'rex.control.v1';

      return bun.upgrade(request, {
        data: { path },
        headers: { 'Sec-WebSocket-Protocol': protocol },
      })
        ? undefined
        : new Response('Upgrade Required', { status: 426 });
    },
    websocket: {
      message: (ws, raw) => {
        if (ws.data.path === '/api/data')
          data(ws, typeof raw === 'string' ? new TextEncoder().encode(raw) : new Uint8Array(raw));
        else control(ws, String(raw), written);
      },
    },
  });

  return {
    socket,
    session: SESSION,
    block: BLOCK,
    written,
    [Symbol.asyncDispose]: async () => {
      await server.stop(true);
      await rm(folder, { recursive: true, force: true });
    },
  };
};
