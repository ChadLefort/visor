import type { DeviceInput, DevicePlatform } from '@visor/shared/devices';

import { type Hub, hubFetch } from './hub';
import { androidMessage, IOS_TAG, iosMessage, parseScreen, type Screen } from './input';

const decoder = new TextDecoder();

// Bun's WebSocket takes headers, but the app is checked against the DOM's, whose constructor
// doesn't, so it's built through Reflect with Bun's own options type.
const headeredSocket = (url: string, options: Bun.WebSocketOptions): WebSocket =>
  Reflect.construct(WebSocket, [url, options]);

/** Inputs sent before the hub lets the socket in wait this many deep, then the oldest go. */
const QUEUE = 64;
const PRIME_TIMEOUT = 2000;

/** Where a device's socket is on the hub: serve-sim's helper for iOS, serve-emu for Android. */
const socketPath = (platform: DevicePlatform, id: string) =>
  platform === 'ios'
    ? `/vendor/serve-sim/helper/ws?device=${encodeURIComponent(id)}`
    : `/vendor/serve-emu/ws?device=${encodeURIComponent(id)}&frame-meta=1`;

/**
 * serve-sim's helper only takes input once its capture runs, and the H.264 stream doesn't always
 * start it; one short read of the MJPEG stream does.
 */
const primeCapture = async (hub: Hub, id: string) => {
  const response = await hubFetch(
    hub,
    `/vendor/serve-sim/helper/${encodeURIComponent(id)}/stream.mjpeg`,
    { signal: AbortSignal.timeout(PRIME_TIMEOUT) },
  ).catch(() => undefined);

  await response?.body?.cancel().catch(() => {});
};

type SessionOptions = {
  hub: Hub;
  platform: DevicePlatform;
  id: string;
  onClose: () => void;
};

/**
 * One device's socket to the hub. Visor holds it, not the browser, so the browser reaches the hub
 * only through Visor's typed routes. It doesn't keep the hub up: the screen's stream does, and the
 * socket closes when the hub stops. Android's socket also carries the screen, which `watch` hands on.
 */
export const openSession = async ({ hub, platform, id, onClose }: SessionOptions) => {
  if (platform === 'ios') await primeCapture(hub, id);

  const socket = headeredSocket(`${hub.origin.replace(/^http/, 'ws')}${socketPath(platform, id)}`, {
    headers: { Authorization: `Bearer ${hub.token}`, Origin: hub.origin },
  });

  socket.binaryType = 'arraybuffer';

  let admitted = platform === 'android';
  let screen: Screen | undefined;
  let queue: DeviceInput[] = [];
  const watchers = new Set<(packet: Uint8Array) => void>();

  const send = (input: DeviceInput) => {
    const message = platform === 'ios' ? iosMessage(input, screen) : androidMessage(input);

    if (message !== undefined) socket.send(message);
  };

  const flush = () => {
    if (!admitted || socket.readyState !== WebSocket.OPEN) return;

    for (const input of queue) send(input);

    queue = [];
  };

  socket.addEventListener('open', flush);
  socket.addEventListener('message', ({ data }) => {
    if (!(data instanceof ArrayBuffer)) return;

    const bytes = new Uint8Array(data);

    if (platform === 'android') {
      for (const watch of watchers) watch(bytes);

      return;
    }

    if (bytes[0] === IOS_TAG.admitted) {
      admitted = true;
      flush();
    } else if (bytes[0] === IOS_TAG.screen) {
      try {
        screen = parseScreen(JSON.parse(decoder.decode(bytes.subarray(1)))) ?? screen;
      } catch {
        // A screen report that isn't JSON leaves the last one in place.
      }
    }
  });
  socket.addEventListener('close', onClose);
  socket.addEventListener('error', () => socket.close());

  return {
    input: (events: DeviceInput[]) => {
      queue = [...queue, ...events].slice(-QUEUE);
      flush();
    },
    /** Android's screen, a packet at a time, until the returned stop. */
    watch: (onPacket: (packet: Uint8Array) => void) => {
      watchers.add(onPacket);

      return () => watchers.delete(onPacket);
    },
    /** The emulator's encoder starts over with a keyframe, for a viewer that just arrived. */
    requestKeyframe: () => {
      if (platform === 'android' && socket.readyState === WebSocket.OPEN)
        socket.send(JSON.stringify({ type: 'reset-video', ack: false }));
    },
    close: () => socket.close(),
  };
};

export type DeviceSession = Awaited<ReturnType<typeof openSession>>;
