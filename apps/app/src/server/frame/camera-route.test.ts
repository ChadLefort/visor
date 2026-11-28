import { afterEach, describe, expect, test } from 'bun:test';

import { FRAME_CAMERA_LIMITS, type FrameCameraChange } from '@visor/shared/frame-camera';
import { eventually } from '@visor/testing/eventually.fixture';
import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';

import { failure, type PublicEnv } from '~/lib/http/middleware.server';
import { createHomeCamera } from '~/server/home-assistant/camera';
import { FAKE_ANSWER, FAKE_ICE, fakeCameras } from '~/server/home-assistant/camera.fixture';
import { FAKE_TOKEN, startFakeHome } from '~/server/home-assistant/fake-home.fixture';
import { createHomeAssistantLive } from '~/server/home-assistant/live';

import { createFrameCameras } from './camera';
import { createFrameCameraRoutes } from './camera-route';

const cleanup: (() => unknown)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

type Env = PublicEnv & { Variables: { device: string } };

const LOCAL = { candidate: 'candidate:2 1 udp 1 192.0.2.9 40000 typ host', sdpMid: '0' };
const BASE = 'http://frame.test/camera';
const TODAY_RING = '2026-11-13T16:57:00.000Z';

type CamerasOptions = Parameters<typeof createFrameCameras>[0];

const fixture = (
  limits: CamerasOptions['limits'] = {},
  fake: Parameters<typeof fakeCameras>[0] = {},
  timer?: CamerasOptions['timer'],
) => {
  const cameras = fakeCameras(fake);
  const home = startFakeHome({ commands: cameras.commands });

  const live = createHomeAssistantLive({
    config: async () => ({ url: home.url, token: FAKE_TOKEN }),
    idleMs: 30,
  });

  const frames = createFrameCameras({
    source: createHomeCamera({ live }),
    allowed: (entity) => entity !== 'camera.hidden',
    limits,
    ...(timer ? { timer } : {}),
  });

  // The frame's own cookie check, reduced to a header naming the device.
  const paired = createMiddleware<Env>(async (c, next) => {
    const device = c.req.header('x-device');

    if (!device) return c.json({ error: 'Pair again.' }, 401);

    c.set('device', device);
    await next();
  });

  // Today's rings and motion, and each change asked for, as the frame service would take them.
  const changes: { entity: string; change: FrameCameraChange }[] = [];

  const view = {
    today: async (entity: string) => ({
      events: entity === 'camera.front_door' ? [{ kind: 'ring' as const, at: TODAY_RING }] : [],
    }),
    change: async (entity: string, change: FrameCameraChange) => {
      changes.push({ entity, change });
    },
  };

  const app = new Hono<Env>().onError(failure).route(
    '/camera',
    createFrameCameraRoutes(frames, view, paired, () => ({
      streams: new Set(),
      authorized: async () => true,
    })),
  );

  cleanup.push(home.stop, live.close, frames.closeAll);

  const request = (path: string, init: RequestInit & { device?: string } = {}) => {
    const headers = new Headers(init.headers);

    headers.set('x-device', init.device ?? 'frame-1');

    if (init.body) headers.set('content-type', 'application/json');

    return app.request(`${BASE}${path}`, { ...init, headers });
  };

  const start = async (device = 'frame-1') => {
    const response = await request('/camera.front_door/sessions', {
      method: 'POST',
      body: JSON.stringify({ offer: 'v=0 offer' }),
      device,
    });

    expect(response.status).toBe(200);

    return ((await response.json()) as { session: string }).session;
  };

  return { cameras, request, start, changes };
};

// The stream's events as they come, until `count` have or it ends, telling `heard` of each.
const readEvents = async (
  response: Response,
  count: number,
  heard: (events: readonly unknown[]) => void = () => {},
) => {
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  const events: { event: string; data: unknown }[] = [];
  let text = '';

  while (reader && events.length < count) {
    const { done, value } = await reader.read();

    if (done) break;

    text += decoder.decode(value, { stream: true });

    let end = text.indexOf('\n\n');

    while (end >= 0) {
      const [, event = '', data = ''] =
        /^event: (\w+)\ndata: (.*)$/s.exec(text.slice(0, end)) ?? [];

      if (event) {
        events.push({ event, data: JSON.parse(data) });
        heard(events);
      }

      text = text.slice(end + 2);
      end = text.indexOf('\n\n');
    }
  }

  return { events, reader };
};

describe('the frame camera routes', () => {
  test("give today's rings and take the doorbell's settings, checked", async () => {
    const { request, changes } = fixture();
    const today = await request('/camera.front_door/today');

    expect(today.status).toBe(200);
    expect(await today.json()).toEqual({ events: [{ kind: 'ring', at: TODAY_RING }] });

    const saved = await request('/camera.front_door/settings', {
      method: 'POST',
      body: JSON.stringify({ ring: false, quiet: true }),
    });

    expect(saved.status).toBe(200);
    expect(changes).toEqual([
      { entity: 'camera.front_door', change: { ring: false, quiet: true } },
    ]);

    // Anything else, or a camera that isn't one, is refused before it reaches the frame.
    for (const [path, body] of [
      ['/camera.front_door/settings', { ring: 'yes' }],
      ['/camera.front_door/settings', { ring: true, layout: {} }],
      ['/light.porch/settings', { ring: true }],
    ] as const) {
      const refused = await request(path, { method: 'POST', body: JSON.stringify(body) });

      expect(refused.status).toBeGreaterThanOrEqual(400);
    }

    expect(changes).toHaveLength(1);
    // An unpaired frame reads nothing.
    expect((await request('/camera.front_door/today', { device: '' })).status).toBe(401);
  });

  test('give the ICE servers, only for an allowed camera entity', async () => {
    const f = fixture();
    const response = await f.request('/camera.front_door/config');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      iceServers: [FAKE_ICE],
      dataChannel: 'dataSendChannel',
    });
    expect((await f.request('/camera.hidden/config')).status).toBe(404);
    expect((await f.request('/light.kitchen/config')).status).toBe(404);
    expect((await f.request('/camera.front_door/config', { device: '' })).status).toBe(401);
  });

  test('relay an offer, its answer and candidates, and close on DELETE', async () => {
    const f = fixture();
    const session = await f.start();
    const stream = await f.request(`/sessions/${session}/events`);

    expect(stream.headers.get('content-type')).toContain('text/event-stream');

    const { events, reader } = await readEvents(stream, 2);

    expect(events).toEqual([
      { event: 'answer', data: { answer: FAKE_ANSWER } },
      { event: 'candidate', data: expect.objectContaining({ sdpMLineIndex: 0 }) },
    ]);

    const sent = await f.request(`/sessions/${session}/candidates`, {
      method: 'POST',
      body: JSON.stringify(LOCAL),
    });

    expect(sent.status).toBe(200);
    expect(f.cameras.candidates).toEqual([{ session: 'S1', candidate: LOCAL }]);

    expect((await f.request(`/sessions/${session}`, { method: 'DELETE' })).status).toBe(200);
    await eventually(() => f.cameras.closed.includes('S1'));
    await reader?.cancel();

    // Gone for good.
    expect(
      (
        await f.request(`/sessions/${session}/candidates`, {
          method: 'POST',
          body: JSON.stringify(LOCAL),
        })
      ).status,
    ).toBe(404);
  });

  test("keep one frame out of another's session", async () => {
    const f = fixture();
    const session = await f.start();

    expect((await f.request(`/sessions/${session}/events`, { device: 'frame-2' })).status).toBe(
      404,
    );
    expect(
      (await f.request(`/sessions/${session}`, { method: 'DELETE', device: 'frame-2' })).status,
    ).toBe(404);
    expect(f.cameras.open()).toEqual(['S1']);
  });

  test('end a session when its event stream drops', async () => {
    const f = fixture();
    const session = await f.start();
    const stream = await f.request(`/sessions/${session}/events`);
    const { reader } = await readEvents(stream, 2);

    await reader?.cancel();
    await eventually(() => f.cameras.closed.includes('S1'));
  });

  test('end a session nobody follows, one past its time, and the oldest past the limit', async () => {
    const unfollowed = fixture({ followMs: 30 });

    await unfollowed.start();
    await eventually(() => unfollowed.cameras.closed.includes('S1'));

    // The session's limits wait for the test, which ends its time on demand.
    const limits: { ms: number; run: () => void }[] = [];

    const expired = fixture({}, {}, (run, ms) => {
      limits.push({ ms, run });

      return () => {};
    });

    const session = await expired.start();

    // Its time runs out once the frame has heard the answer and a candidate.
    const { events } = await readEvents(
      await expired.request(`/sessions/${session}/events`),
      3,
      (heard) => {
        if (heard.length === 2)
          for (const limit of limits) if (limit.ms === FRAME_CAMERA_LIMITS.sessionMs) limit.run();
      },
    );

    expect(events.at(-1)).toEqual({ event: 'closed', data: { reason: 'expired' } });
    await eventually(() => expired.cameras.closed.includes('S1'));

    const limited = fixture({ perFrame: 1 });

    await limited.start();
    await limited.start('frame-2');
    await limited.start();
    await eventually(() => limited.cameras.closed.includes('S1'));
    expect(limited.cameras.open().sort()).toEqual(['S2', 'S3']);
  });

  test('refuse a bad offer and a bad candidate', async () => {
    const f = fixture();

    const empty = await f.request('/camera.front_door/sessions', {
      method: 'POST',
      body: JSON.stringify({ offer: '' }),
    });

    expect(empty.status).toBe(400);

    const session = await f.start();

    const bad = await f.request(`/sessions/${session}/candidates`, {
      method: 'POST',
      body: JSON.stringify({ candidate: 'x', sdpMLineIndex: -1 }),
    });

    expect(bad.status).toBe(400);
    expect((await f.request('/sessions/not-a-uuid', { method: 'DELETE' })).status).toBe(404);
  });
});
