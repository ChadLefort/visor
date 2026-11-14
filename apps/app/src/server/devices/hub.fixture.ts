// A stand-in expo-device-hub: answers the routes Visor uses for one simulator, records every request
// and input in the `--record` file, and prints its token in a startup link as the real hub does.
// With `--hold-start`, an attach runs until `/__attached` arrives, as a booting simulator's does.
import { renameSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: {
    host: { type: 'string' },
    port: { type: 'string' },
    'require-token': { type: 'boolean' },
    platform: { type: 'string' },
    record: { type: 'string' },
    'hold-start': { type: 'boolean' },
  },
});

const TOKEN = 'fixture-token';
const requests: { path: string; authorized: boolean; cookie: boolean }[] = [];
const inputs: (number[] | string)[] = [];
/** Each H.264 bitrate a stream-settings PATCH set, in order. */
const bitrates: number[] = [];
let bitrate = 6_000_000;
let attached = false;
let attaching: Promise<void> | undefined;
let finishAttach = () => {};
let origin = '';

// Written whole and renamed in place, so a test reading it mid-request never sees half a file.
const record = () => {
  if (!values.record) return;

  writeFileSync(`${values.record}.next`, JSON.stringify({ origin, requests, inputs, bitrates }));
  renameSync(`${values.record}.next`, values.record);
};

// serve-sim's start, which boots and attaches; like the real one, it refuses a second start while
// one is still attaching.
const start = async () => {
  if (attaching)
    return Response.json(
      {
        ok: false,
        error:
          'Cannot release launch state for this simulator while this process is updating it. Run cleanup again after the command finishes.',
      },
      { status: 500 },
    );

  attaching = values['hold-start']
    ? new Promise((resolve) => {
        finishAttach = resolve;
      })
    : Promise.resolve();
  await attaching;
  attaching = undefined;
  attached = true;

  return Response.json({ ok: true });
};

// AVCC records: each one's length, then tag 4 (a JPEG seed) or 1 (a description) and a few bytes
// standing in for it.
const avccRecords = new Uint8Array([0, 0, 0, 4, 4, 0xff, 0xd8, 0xff, 0, 0, 0, 2, 1, 0x42]);

// serve-sim's stream settings, of which Visor only changes the H.264 bitrate.
const streamSettings = async (request: Request) => {
  if (request.method === 'PATCH') {
    bitrate = (await request.json()).h264Bitrate;
    bitrates.push(bitrate);
    record();
  }

  return Response.json({
    mjpegFps: 60,
    mjpegQuality: 0.7,
    maxDimension: 0,
    h264Bitrate: bitrate,
    h264Fps: 60,
  });
};

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: Number(values.port),
  // An endless stream stays open however quiet it is, as the real hub's does.
  idleTimeout: 0,
  fetch(request, bun) {
    const url = new URL(request.url);
    const authorized = request.headers.get('authorization') === `Bearer ${TOKEN}`;

    // Stands in for a hub that crashed.
    if (url.pathname === '/__exit') setTimeout(() => process.exit(1), 10);

    // Lets a held attach finish.
    if (url.pathname === '/__attached') {
      finishAttach();

      return new Response(null, { status: 204 });
    }

    requests.push({ path: url.pathname, authorized, cookie: request.headers.has('cookie') });
    record();

    if (!authorized) return new Response('Unauthorized', { status: 401 });

    if (
      (url.pathname === '/vendor/serve-sim/helper/ws' || url.pathname === '/vendor/serve-emu/ws') &&
      bun.upgrade(request, { data: { android: url.pathname.includes('serve-emu') } })
    )
      return undefined;

    if (url.pathname === '/vendor/serve-sim/api')
      return Response.json(attached ? { device: url.searchParams.get('device') } : null);

    if (url.pathname === '/vendor/serve-sim/grid/api/start') return start();

    if (url.pathname === '/vendor/serve-sim/grid/api/shutdown') return Response.json({ ok: true });

    if (url.pathname.endsWith('/stream.avcc')) return new Response(avccRecords);

    if (url.pathname.endsWith('/stream-settings')) return streamSettings(request);

    // Like serve-sim's, the MJPEG stream runs until the reader goes away.
    if (url.pathname.endsWith('/stream.mjpeg'))
      return new Response(
        new ReadableStream({
          start: (controller) => controller.enqueue(new TextEncoder().encode('--frame\r\n')),
        }),
      );

    return new Response('Not found', { status: 404 });
  },
  websocket: {
    data: {} as { android: boolean },
    // serve-sim admits the socket; serve-emu starts sending the screen, here one tiny packet.
    open: (socket) => {
      socket.send(new Uint8Array(socket.data.android ? [0, 0, 0, 1, 0x67] : [0x83]));
    },
    message: (_socket, message) => {
      inputs.push(typeof message === 'string' ? message : [...new Uint8Array(message)]);
      record();
    },
  },
});

origin = `http://127.0.0.1:${server.port}`;
record();

console.log(
  `Expo Device Hub ready\n\n  Local:   http://localhost:${server.port}/?token=${TOKEN}\n`,
);
