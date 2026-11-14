import { getLogger } from '@logtape/logtape';
import type { Device, DeviceInput, DeviceList } from '@visor/shared/devices';
import * as z from 'zod/mini';

import { memoPromise } from '@/server/cache/promises';

import { createDeviceCatalog, type DeviceRunner, unavailable } from './catalog';
import { createHubSupervisor, type Hub, hubFetch, type HubSupervisor, hubVersion } from './hub';
import { AVD_PREFIX } from './list';
import { type DeviceSession, openSession } from './session';
import { type DeviceToolchain, findToolchain } from './toolchain';

const logger = getLogger(['visor', 'devices']);

const BOOT_TIMEOUT = 180_000;
/** How long one listing answers the devices views polling, so a window and a phone share it. */
const LIST_REUSE_MS = 3_000;
/** serve-sim's AVCC tag for its JPEG seed, which comes before the H.264. */
const SEED_TAG = 4;

const StreamSettingsSchema = z.object({ h264Bitrate: z.number() });

const HubResultSchema = z.object({
  ok: z.boolean(),
  serial: z.optional(z.string()),
  error: z.optional(z.string()),
});

const hubJson = async (hub: Hub, path: string, body: object) => {
  const response = await hubFetch(hub, path, {
    method: 'POST',
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(BOOT_TIMEOUT),
  });

  const result = HubResultSchema.safeParse(await response.json().catch(() => undefined));

  if (!response.ok || !result.success || !result.data.ok)
    throw unavailable(
      result.data?.error
        ? `The device hub could not do that: ${result.data.error}`
        : 'The device hub could not do that. Try again.',
    );

  return result.data;
};

// serve-sim's helper shows a simulator once it's attached; attaching boots it too.
const attachHelper = async (hub: Hub, device: Device) => {
  const current = await hubFetch(
    hub,
    `/vendor/serve-sim/api?device=${encodeURIComponent(device.id)}`,
  );

  if ((await current.json().catch(() => null)) === null)
    await hubJson(hub, '/vendor/serve-sim/grid/api/start', { udid: device.id });
};

// Stops waiting when `signal` aborts, leaving `work` to finish for whoever asks next.
const until = <T>(work: Promise<T>, signal?: AbortSignal) => {
  if (!signal) return work;

  signal.throwIfAborted();

  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);

    signal.addEventListener('abort', abort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
};

/**
 * One attach per simulator at a time. The hub refuses a second start while one is still attaching,
 * and the list reads Booted well before Boot's attach is done, so a screen asking then waits for that
 * one. A screen that goes away stops waiting; the attach finishes for the next, holding the hub
 * until it does.
 */
const createAttacher = (hub: HubSupervisor) => {
  const attaching = new Map<string, Promise<void>>();

  const run = async (device: Device) => {
    const release = hub.hold();

    try {
      await attachHelper(await hub.ensure(), device);
    } finally {
      release();
    }
  };

  return (device: Device, signal?: AbortSignal) => {
    if (device.platform !== 'ios') return Promise.resolve();

    let pending = attaching.get(device.id);

    if (!pending) {
      pending = run(device).finally(() => attaching.delete(device.id));
      // Everyone waiting may have gone; its failure is theirs to see, not an unhandled one.
      pending.catch(() => {});
      attaching.set(device.id, pending);
    }

    return until(pending, signal);
  };
};

type Attach = ReturnType<typeof createAttacher>;

/**
 * Asks a simulator's encoder for a fresh keyframe. serve-sim's helper has no keyframe request, so a
 * stream setting changing is the only way: the bitrate goes up one and back, and the encoder starts
 * over with a keyframe each time. This goes once serve-sim adds a keyframe request.
 *
 * One nudge at a time per simulator, so none reads another's raised bitrate as the one to restore.
 * Each holds the hub until it's done, so a viewer that has already gone can't stop it halfway.
 */
const createKeyframeRequests = (supervisor: Pick<HubSupervisor, 'hold'>) => {
  const queues = new Map<string, Promise<void>>();

  const nudge = async (hub: Hub, udid: string) => {
    const path = `/vendor/serve-sim/helper/${encodeURIComponent(udid)}/stream-settings`;
    const current = StreamSettingsSchema.parse(await (await hubFetch(hub, path)).json());

    for (const h264Bitrate of [current.h264Bitrate + 1, current.h264Bitrate]) {
      const response = await hubFetch(hub, path, {
        method: 'PATCH',
        body: JSON.stringify({ h264Bitrate }),
      });

      if (!response.ok) throw new Error(`The hub answered ${response.status}.`);
    }
  };

  return (hub: Hub, udid: string) => {
    const release = supervisor.hold();

    const queued = (queues.get(udid) ?? Promise.resolve())
      .then(() => nudge(hub, udid))
      .catch((error: unknown) => {
        logger.warn('The simulator stream got no fresh keyframe: {error}', { error });
      })
      .finally(() => {
        release();

        if (queues.get(udid) === queued) queues.delete(udid);
      });

    queues.set(udid, queued);
  };
};

type RequestKeyframe = ReturnType<typeof createKeyframeRequests>;

/**
 * Runs `onVideo` once serve-sim's AVCC stream carries a record past its JPEG seed. By then the helper
 * has subscribed this viewer to the encoder, so a keyframe asked for after that reaches it.
 */
const watchVideo = (onVideo: () => void) => {
  const header: number[] = [];
  let skip = 0;
  let seen = false;

  const isVideo = (chunk: Uint8Array) => {
    for (let index = 0; index < chunk.length;) {
      if (skip > 0) {
        const taken = Math.min(skip, chunk.length - index);

        skip -= taken;
        index += taken;
        continue;
      }

      header.push(chunk[index] ?? 0);
      index += 1;

      if (header.length < 5) continue;

      if (header[4] !== SEED_TAG) return true;

      // The record's length counts its tag, which is already read.
      skip = new DataView(Uint8Array.from(header).buffer).getUint32(0) - 1;
      header.length = 0;
    }

    return false;
  };

  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      if (!seen && isVideo(chunk)) {
        seen = true;
        onVideo();
      }

      controller.enqueue(chunk);
    },
  });
};

// Each packet goes out behind its length, so the browser can tell where one ends.
const androidVideo = (session: DeviceSession, signal: AbortSignal, release: () => void) => {
  let stop = () => {};

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const unwatch = session.watch((packet) => {
        const framed = new Uint8Array(4 + packet.length);

        new DataView(framed.buffer).setUint32(0, packet.length);
        framed.set(packet, 4);
        controller.enqueue(framed);
      });

      stop = () => {
        unwatch();
        release();
      };
      signal.addEventListener('abort', stop, { once: true });
      session.requestKeyframe();
    },
    cancel: () => stop(),
  });

  return { type: 'application/octet-stream', body };
};

// The hub's stream, which lets go of the hub however it ends: drained, failed or cancelled.
const releasing = (body: ReadableStream<Uint8Array>, release: () => void) => {
  const reader = body.getReader();

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const chunk = await reader.read();

        if (!chunk.done) return controller.enqueue(chunk.value);

        release();
        controller.close();
      } catch (error) {
        release();
        controller.error(error);
      }
    },
    cancel: (reason) => {
      release();

      return reader.cancel(reason);
    },
  });
};

// serve-sim's H.264 or MJPEG for a simulator, through the hub with Visor's token.
const iosVideo = async (
  { attach, requestKeyframe }: { attach: Attach; requestKeyframe: RequestKeyframe },
  hub: Hub,
  device: Device,
  format: 'h264' | 'mjpeg',
  signal: AbortSignal,
  release: () => void,
) => {
  // Attaching boots a simulator, so a stream retrying after Shut down mustn't start it again.
  if (!device.booted) throw unavailable('The simulator is off. Boot it to see its screen.');

  await attach(device, signal);

  const file = format === 'h264' ? 'stream.avcc' : 'stream.mjpeg';

  const response = await hubFetch(
    hub,
    `/vendor/serve-sim/helper/${encodeURIComponent(device.id)}/${file}`,
    {
      signal,
    },
  );

  if (!response.ok || !response.body)
    throw unavailable('The simulator is not streaming. Try again.');

  // The helper hands a new viewer its cached keyframe, or none, and an idle encoder sends no other,
  // so live frames would land on a stale picture. A decoder that resets comes back as a new viewer.
  const body =
    format === 'h264'
      ? response.body.pipeThrough(watchVideo(() => requestKeyframe(hub, device.id)))
      : response.body;

  return {
    type: response.headers.get('Content-Type') ?? 'application/octet-stream',
    body: releasing(body, release),
  };
};

/** Each device's socket to the hub, opened on its first input or Android stream. */
const createSessions = (hub: HubSupervisor) => {
  const sessions = new Map<string, Promise<DeviceSession>>();

  const close = (id: string) => {
    void sessions.get(id)?.then(
      (open) => open.close(),
      () => {},
    );
    sessions.delete(id);
  };

  return {
    open: (device: Device) => {
      let opened = sessions.get(device.id);

      if (!opened) {
        opened = hub.ensure().then((running) =>
          openSession({
            hub: running,
            platform: device.platform,
            id: device.id,
            onClose: () => sessions.delete(device.id),
          }),
        );
        opened.catch(() => sessions.delete(device.id));
        sessions.set(device.id, opened);
      }

      return opened;
    },
    close,
    closeAll: () => {
      for (const id of sessions.keys()) close(id);
    },
  };
};

/**
 * The devices and the tools they run with, one listing answering the views polling close together.
 * The hub's state is read fresh each time, as it costs nothing.
 */
const createListing = (
  catalog: ReturnType<typeof createDeviceCatalog>,
  hub: Pick<HubSupervisor, 'running'>,
) => {
  // The list is read again after LIST_REUSE_MS, or at once once a boot or shutdown has run.
  const listing = memoPromise(() => catalog.list(), { ttlMs: LIST_REUSE_MS });

  return {
    list: async (): Promise<DeviceList> => {
      const [devices, version] = await Promise.all([listing(), hubVersion()]);
      const known = catalog.toolchain();

      return {
        devices,
        tools: {
          xcode: { path: known.developerDir, problem: known.xcodeProblem },
          android: { path: known.sdk, problem: known.androidProblem },
          hub: { version, running: hub.running() },
        },
      };
    },
    /** Runs an action that changes the devices, so the next list reads them again. */
    changing: async <T>(action: () => Promise<T>) => {
      try {
        return await action();
      } finally {
        listing.clear();
      }
    },
  };
};

type DevicesOptions = {
  toolchain?: () => Promise<DeviceToolchain>;
  run?: DeviceRunner;
  hubCommand?: () => string[];
  hubIdleStop?: number;
};

/** Lists, boots and shows this machine's iOS simulators and Android emulators. */
export const createDevices = ({
  toolchain = findToolchain,
  run,
  hubCommand,
  hubIdleStop,
}: DevicesOptions = {}) => {
  const catalog = createDeviceCatalog(toolchain, run);

  const hub = createHubSupervisor({
    command: hubCommand,
    idleStop: hubIdleStop,
    env: catalog.env,
    // A platform the machine can't run would only fill the hub's log with failed probes.
    args: () => {
      const { sdk, developerDir } = catalog.toolchain();

      if (!sdk) return ['--platform', 'ios'];

      return developerDir ? [] : ['--platform', 'android'];
    },
  });

  const sessions = createSessions(hub);
  const ios = { attach: createAttacher(hub), requestKeyframe: createKeyframeRequests(hub) };
  const { list, changing } = createListing(catalog, hub);

  return {
    list,
    /** Boots a device and attaches its stream; an emulator comes back under its new serial. */
    boot: (id: string) =>
      changing(async () => {
        const device = await catalog.find(id);

        if (device.platform === 'ios') {
          await ios.attach(device);

          return { id };
        }

        if (device.booted) return { id };

        const name = id.slice(AVD_PREFIX.length);

        const result = await hubJson(await hub.ensure(), '/api/devices/boot', {
          platform: 'android',
          id: name,
          name,
        });

        return { id: result.serial ?? id };
      }),
    shutdown: (id: string) =>
      changing(async () => {
        const device = await catalog.find(id);
        const running = await hub.current();

        sessions.close(id);

        // serve-sim's own shutdown also drops its capture, which would otherwise outlive a reboot.
        if (!running) await catalog.shutdown(device);
        else if (device.platform === 'ios')
          await hubJson(running, '/vendor/serve-sim/grid/api/shutdown', { udid: id });
        else await hubJson(running, '/api/devices/shutdown', { platform: 'android', id });
      }),
    /** The device's screen. The hub stays up while it streams. */
    video: async (id: string, format: 'h264' | 'mjpeg', signal: AbortSignal) => {
      // Not the last listing: a simulator shut down since then must read as off.
      const device = await catalog.refreshed(id);
      const release = hub.hold();

      signal.addEventListener('abort', release, { once: true });

      try {
        return device.platform === 'android'
          ? androidVideo(await sessions.open(device), signal, release)
          : await iosVideo(ios, await hub.ensure(), device, format, signal, release);
      } catch (error) {
        release();
        throw error;
      }
    },
    input: async (id: string, events: DeviceInput[]) =>
      (await sessions.open(await catalog.find(id))).input(events),
    screenshot: async (id: string) => catalog.screenshot(await catalog.find(id)),
    close: () => {
      sessions.closeAll();
      hub.stop();
    },
  };
};

export type Devices = ReturnType<typeof createDevices>;
