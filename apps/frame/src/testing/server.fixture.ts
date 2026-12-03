import { join, normalize } from 'node:path';

import {
  FRAME_API_PATH,
  FRAME_COOKIE,
  FRAME_PAGE_PATH,
  FrameBrightnessSchema,
  FrameHomeCallSchema,
  FramePairSchema,
  FramePhotoChoiceSchema,
} from '@visor/shared/frame/frame';
import type {
  FrameHome,
  FrameHomeCall,
  FramePhotoChoices,
  FramePhotos,
} from '@visor/shared/frame/frame';
import type { FrameVacuumUpkeep } from '@visor/shared/frame/frame-vacuum';

import { createFakeRelay, ringEvent } from '../camera/relay.fixture';
import {
  FIXTURE_CHAT,
  FIXTURE_LINKED_CHAT,
  fixtureCameraToday,
  fixtureChat,
  fixtureLinkedChat,
  fixtureMediaQueue,
  fixturePhotoChoices,
  fixtureSections,
  fixtureSensorRange,
  fixtureVacuumMap,
  fixtureVacuumUpkeep,
} from './sections.fixture';

export const FIXTURE_CODE = 'fixture-setup-code-0001';
const TOKEN = 'fixture-frame-token';

type Call = { path: string; body: unknown };

const encoder = new TextEncoder();

const event = (name: string, data: unknown) =>
  encoder.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);

const ART = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 440 440"><rect width="440" height="440" fill="#3b4a5c"/><circle cx="305" cy="125" r="55" fill="#e5c07b"/><rect y="260" width="440" height="60" fill="#55657a"/><rect y="320" width="440" height="120" fill="#2e3a48"/></svg>`;

// A photo the WebView decodes like a JPEG, without shipping images in the repository: 1280 by 800,
// or 600 by 800 for an id starting `portrait`, a 3:4 photo as Visor fits it inside 1280 by 800.
const photo = (id: string) => {
  const hue = Array.from(id).reduce((sum, char) => sum + char.charCodeAt(0) * 37, 0) % 360;
  const [width, height] = id.startsWith('portrait') ? [600, 800] : [1280, 800];

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><linearGradient id="g" x2="0" y2="1"><stop offset="0" stop-color="hsl(${hue},40%,35%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360},45%,18%)"/></linearGradient></defs><rect width="${width}" height="${height}" fill="url(#g)"/><circle cx="${width / 2}" cy="${height / 2}" r="90" fill="hsl(${(hue + 30) % 360},70%,75%)"/></svg>`;
};

const cookieOf = (request: Request, name = FRAME_COOKIE) =>
  request.headers
    .get('cookie')
    ?.split(/;\s*/)
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);

export const OWNER_COOKIE = { name: 'visor_owner', value: 'fixture-owner' } as const;

const signedIn = (request: Request) => cookieOf(request, OWNER_COOKIE.name) === OWNER_COOKIE.value;

const applyCall = (
  home: FrameHome,
  entity: string,
  service: string,
  data: FrameHomeCall['data'],
) => {
  const next: Record<string, string> = {
    turn_on: 'on',
    turn_off: 'off',
    lock: 'locked',
    unlock: 'unlocked',
    open_cover: 'open',
    close_cover: 'closed',
    alarm_arm_home: 'armed_home',
    alarm_arm_away: 'armed_away',
    alarm_disarm: 'disarmed',
  };

  return {
    ...home,
    entities: home.entities.map((item) => {
      if (item.id !== entity) return item;

      if (service === 'media_play_pause') {
        return { ...item, state: item.state === 'playing' ? 'paused' : 'playing' };
      }

      const moved = service === 'set_cover_position' ? data?.position : undefined;
      const speed = service === 'set_percentage' ? data?.percentage : undefined;

      const state =
        (moved === undefined ? undefined : moved > 0 ? 'open' : 'closed') ??
        (speed === undefined ? undefined : speed > 0 ? 'on' : 'off') ??
        next[service] ??
        item.state;

      return {
        ...item,
        state,
        ...(data?.brightness === undefined ? {} : { brightness: data.brightness }),
        ...(data?.temperature === undefined ? {} : { target: data.temperature }),
        ...(moved === undefined ? {} : { position: moved }),
        ...(service === 'set_cover_tilt_position' ? { tilt: data?.position } : {}),
        ...(speed === undefined ? {} : { percentage: speed }),
        ...(service === 'oscillate' ? { oscillating: data?.oscillating } : {}),
        ...(service === 'set_direction' && (data?.mode === 'forward' || data?.mode === 'reverse')
          ? { direction: data.mode }
          : {}),
        ...(service === 'set_preset_mode' && item.kind === 'fan' ? { preset: data?.mode } : {}),
      };
    }),
  };
};

export const startFrameServer = ({
  dist,
  paired = true,
  port = 0,
  now,
  timeZone,
  photo: drawPhoto = photo,
}: {
  dist: string;
  paired?: boolean;
  port?: number;
  now?: number;
  timeZone?: string;
  photo?: (id: string) => string;
}) => {
  const clock = () => now ?? Date.now();
  const sections: Record<string, unknown> = fixtureSections(clock(), timeZone);
  const streams = new Set<ReadableStreamDefaultController<Uint8Array>>();
  const calls: Call[] = [];
  const failing = new Set<string>();
  const confirms = new Map<string, string>();
  const relay = createFakeRelay();
  let isPaired = paired;
  let upkeepNow: FrameVacuumUpkeep = fixtureVacuumUpkeep(clock());
  let photoChoices: FramePhotoChoices = fixturePhotoChoices();
  let delayMs = 0;
  let held: Promise<void> | undefined;
  let refusing = false;

  const broadcast = (name: string, data: unknown) => {
    for (const stream of streams) stream.enqueue(event(name, data));
  };

  const page = async (path: string) => {
    const asked = normalize(path.slice(FRAME_PAGE_PATH.length) || 'index.html');
    const relative = asked.startsWith('camera/') ? 'index.html' : asked;

    if (relative.startsWith('..')) return new Response('Not found', { status: 404 });

    const file = Bun.file(join(dist, relative));

    if (!(await file.exists())) return new Response('Not found', { status: 404 });

    return new Response(file, {
      headers: {
        'cache-control':
          relative === 'index.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
      },
    });
  };

  const stream = () => {
    let held: ReadableStreamDefaultController<Uint8Array> | undefined;

    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          held = controller;
          streams.add(controller);

          for (const [name, data] of Object.entries(sections)) {
            controller.enqueue(event(name, data));
          }
        },
        cancel() {
          if (held) streams.delete(held);
        },
      }),
      { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } },
    );
  };

  const upkeep = () => upkeepNow;

  const upkeepCall = ({ service, data }: FrameHomeCall) => {
    const { quiet, volume } = upkeepNow;

    if (quiet && data?.part === quiet.id) {
      upkeepNow = { ...upkeepNow, quiet: { ...quiet, on: service === 'turn_on' } };
    } else if (volume && data?.part === volume.id && data.value !== undefined) {
      upkeepNow = { ...upkeepNow, volume: { ...volume, value: data.value } };
    } else return false;

    return true;
  };

  const homeCall = (body: unknown) => {
    const parsed = FrameHomeCallSchema.safeParse(body);

    if (!parsed.success) return Response.json({ error: 'Bad call' }, { status: 400 });

    const call = parsed.data;

    if (upkeepCall(call)) return Response.json({ status: 'done' });

    const home = sections.home as FrameHome;
    const target = home.entities.find((item) => item.id === call.entity);

    if (!target) return Response.json({ error: 'Unknown entity' }, { status: 404 });

    // Stop only halts a cover, locking only secures and arming only guards, so Visor never asks
    // first for them.
    const asks =
      target.sensitive &&
      call.service !== 'stop_cover' &&
      call.service !== 'lock' &&
      !call.service.startsWith('alarm_arm');

    if (asks && (!call.confirm || confirms.get(call.entity) !== call.confirm)) {
      const token = `confirm-${call.entity}-${call.service}`;

      confirms.set(call.entity, token);

      const open = call.service === 'unlock' || call.service === 'open_cover';

      if (call.service === 'alarm_disarm') {
        return Response.json({
          status: 'confirm',
          confirm: token,
          title: `Disarm ${target.name}?`,
          body: 'Its sensors stop watching until someone arms it again.',
          label: 'Disarm',
        });
      }

      return Response.json({
        status: 'confirm',
        confirm: token,
        title: `${open ? (target.kind === 'lock' ? 'Unlock' : 'Open') : 'Close'} ${target.name}?`,
        body:
          target.kind === 'lock'
            ? 'Anyone at the door can open it until it locks again.'
            : 'It stays open until you close it.',
        label: open ? (target.kind === 'lock' ? 'Unlock' : 'Open') : 'Close',
      });
    }

    confirms.delete(call.entity);
    sections.home = applyCall(home, call.entity, call.service, call.data);
    broadcast('home', sections.home);

    return Response.json({ status: 'done' });
  };

  const brightness = (body: unknown) => {
    const parsed = FrameBrightnessSchema.safeParse(body);

    if (!parsed.success) return Response.json({ error: 'Bad brightness' }, { status: 400 });

    sections.brightness = parsed.data;
    broadcast('brightness', parsed.data);

    return Response.json({ ok: true });
  };

  const choosePhotos = (body: unknown) => {
    const parsed = FramePhotoChoiceSchema.safeParse(body);

    if (!parsed.success || !photoChoices.connected) {
      return Response.json({ error: 'Bad choice' }, { status: 400 });
    }

    const { source = photoChoices.source, order = photoChoices.order } = parsed.data;

    photoChoices = { ...photoChoices, ...(source ? { source } : {}), order };
    sections.photos = { ...(sections.photos as FramePhotos), order };
    broadcast('photos', sections.photos);

    return Response.json({ ok: true });
  };

  const api = async (request: Request, path: string) => {
    const route = path.slice(FRAME_API_PATH.length);

    if (route === '/pair' && request.method === 'POST') {
      const parsed = FramePairSchema.safeParse(await request.json().catch(() => undefined));

      if (!parsed.success || parsed.data.code !== FIXTURE_CODE) {
        return Response.json({ error: 'Unknown code' }, { status: 400 });
      }

      isPaired = true;

      return Response.json(
        { id: 'frame-1', name: 'Frame' },
        {
          headers: {
            'set-cookie': `${FRAME_COOKIE}=${TOKEN}; Path=${FRAME_API_PATH}; HttpOnly; SameSite=Strict`,
          },
        },
      );
    }

    if (!signedIn(request) && (!isPaired || cookieOf(request) !== TOKEN)) {
      return Response.json({ error: 'Pair this frame' }, { status: 401 });
    }

    if (route === '/stream') {
      return refusing ? Response.json({ error: 'Restarting' }, { status: 503 }) : stream();
    }

    if (/^\/camera\/camera\.[a-z0-9_]+\/today$/.test(route)) {
      return Response.json(fixtureCameraToday(clock()));
    }

    const camera = /^\/camera\/camera\.[a-z0-9_]+\/settings$/.test(route)
      ? undefined
      : await relay.handle(request, route);

    if (camera) return camera;

    if (route.startsWith('/chats/') && request.method === 'GET') {
      if (route === `/chats/${FIXTURE_CHAT}`) return Response.json(fixtureChat());

      // Android sends the linked key's ~ encoded, which Visor's router decodes.
      return decodeURIComponent(route) === `/chats/${FIXTURE_LINKED_CHAT}`
        ? Response.json(fixtureLinkedChat())
        : Response.json({ error: 'Not found' }, { status: 404 });
    }

    if (route.startsWith('/home/vacuum-map/')) return Response.json(fixtureVacuumMap());

    if (route.startsWith('/home/vacuum-upkeep/')) return Response.json(upkeep());

    const range = /^\/home\/history\/([^/]+)\/(7|30)$/.exec(route);

    if (range) {
      await Bun.sleep(150);

      if (failing.delete(route)) return Response.json({ error: 'Unavailable' }, { status: 503 });

      const humid = decodeURIComponent(range[1] ?? '').includes('humidity');

      return Response.json(
        fixtureSensorRange(
          clock(),
          range[2] === '7' ? '7' : '30',
          humid ? 60 : 70,
          humid ? '%' : '°F',
        ),
      );
    }

    if (route.startsWith('/home/media-queue/')) return Response.json(fixtureMediaQueue());

    if (route.startsWith('/home/media-art/')) {
      return new Response(ART, { headers: { 'content-type': 'image/svg+xml' } });
    }

    if (route.startsWith('/photos/')) {
      const id = decodeURIComponent(route.slice('/photos/'.length));

      if (id.startsWith('missing')) return new Response('Not found', { status: 404 });

      if (id.startsWith('slow')) await Bun.sleep(1500);

      return new Response(drawPhoto(id), {
        headers: {
          'content-type': 'image/svg+xml',
          'cache-control': 'public, max-age=31536000, immutable',
        },
      });
    }

    if (route === '/photo-source' && request.method === 'GET') {
      return failing.delete(route)
        ? Response.json({ error: 'Unavailable' }, { status: 503 })
        : Response.json(photoChoices);
    }

    if (request.method !== 'POST') return Response.json({ error: 'Not found' }, { status: 404 });

    const body: unknown = await request.json().catch(() => undefined);

    calls.push({ path: route, body });

    if (delayMs) await Bun.sleep(delayMs);

    if (held) await held;

    if (failing.delete(route)) return Response.json({ error: 'Unavailable' }, { status: 503 });

    if (route === '/home/call') return homeCall(body);

    if (route === '/brightness') return brightness(body);

    if (route === '/photo-source') return choosePhotos(body);

    if (route === `/chats/${FIXTURE_CHAT}/listen`) {
      return Response.json({ satellite: 'Kitchen Voice' });
    }

    return Response.json({ ok: true });
  };

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port,
    idleTimeout: 0,
    fetch: async (request) => {
      const path = new URL(request.url).pathname;

      if (path === '/' || path === '/frame') return Response.redirect(FRAME_PAGE_PATH, 302);

      if (path.startsWith(FRAME_PAGE_PATH)) return page(path);

      if (path.startsWith(`${FRAME_API_PATH}/`)) return api(request, path);

      return new Response('Not found', { status: 404 });
    },
  });

  return {
    url: `${server.url.origin}${FRAME_PAGE_PATH}`,
    origin: server.url.origin,
    calls,
    push: (name: string, data: unknown) => {
      sections[name] = data;
      broadcast(name, data);
    },
    section: (name: string) => sections[name],
    setPhotoChoices: (next: FramePhotoChoices) => {
      photoChoices = next;
    },
    setUpkeep: (next: FrameVacuumUpkeep) => {
      upkeepNow = next;
    },
    cameraSessions: relay.sessions,
    ring: (camera: string, at = new Date().toISOString()) => {
      for (const stream of streams) stream.enqueue(ringEvent({ camera, at }));
    },
    send: (name: string, data: unknown) => broadcast(name, data),
    dropStreams: () => {
      for (const controller of streams) controller.close();

      streams.clear();
    },
    openStreams: () => streams.size,
    refuseStreams: (on: boolean) => {
      refusing = on;
    },
    failNext: (route: string) => failing.add(route),
    delay: (ms: number) => {
      delayMs = ms;
    },
    hold: () => {
      const { promise, resolve } = Promise.withResolvers<void>();

      held = promise;

      return () => {
        held = undefined;
        resolve();
      };
    },
    unpair: () => {
      isPaired = false;
    },
    stop: () => server.stop(true),
  };
};

export type FrameServer = ReturnType<typeof startFrameServer>;
