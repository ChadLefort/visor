import type { DeviceInput, DevicePlatform } from '@visor/shared/devices/devices';

import { hubFetch } from './hub';
import type { Hub } from './hub';
import { androidMessage, IOS_TAG, iosMessage, parseScreen } from './input';
import type { Screen } from './input';

const decoder = new TextDecoder();

const headeredSocket = (url: string, options: Bun.WebSocketOptions): WebSocket =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Bun's lib.dom-preferring WebSocket type hides the headers constructor Bun runs.
  Reflect.construct(WebSocket, [url, options]) as WebSocket;

const QUEUE = 64;
const PRIME_TIMEOUT = 2000;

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

type Watcher = { onPacket: (packet: Uint8Array) => void; onEnd: () => void };

type SessionOptions = {
  hub: Hub;
  platform: DevicePlatform;
  id: string;
  onClose: () => void;
};

export const openSession = async ({ hub, platform, id, onClose }: SessionOptions) => {
  if (platform === 'ios') await primeCapture(hub, id);

  const socket = headeredSocket(`${hub.origin.replace(/^http/, 'ws')}${socketPath(platform, id)}`, {
    headers: { Authorization: `Bearer ${hub.token}`, Origin: hub.origin },
  });

  socket.binaryType = 'arraybuffer';

  let admitted = platform === 'android';
  let screen: Screen | undefined;
  let queue: DeviceInput[] = [];
  const watchers = new Set<Watcher>();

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
      for (const { onPacket } of watchers) onPacket(bytes);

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
  socket.addEventListener('close', () => {
    onClose();

    for (const { onEnd } of watchers) onEnd();
  });
  socket.addEventListener('error', () => socket.close());

  return {
    input: (events: DeviceInput[]) => {
      queue = [...queue, ...events].slice(-QUEUE);
      flush();
    },
    watch: (watcher: Watcher) => {
      watchers.add(watcher);

      return () => watchers.delete(watcher);
    },
    requestKeyframe: () => {
      if (platform === 'android' && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'reset-video', ack: false }));
      }
    },
    close: () => socket.close(),
  };
};

export type DeviceSession = Awaited<ReturnType<typeof openSession>>;
