import { afterEach, expect, test } from 'bun:test';

import type { FrameCameraEvent } from '@visor/shared/frame-camera';
import { eventually } from '@visor/testing/eventually.fixture';

import { createHomeCamera } from './camera';
import { FAKE_ANSWER, FAKE_ICE, FAKE_REMOTE_CANDIDATE, fakeCameras } from './camera.fixture';
import { FAKE_TOKEN, startFakeHome } from './fake-home.fixture';
import { createHomeAssistantLive } from './live';

const cleanup: (() => unknown)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const LOCAL = { candidate: 'candidate:2 1 udp 1 192.0.2.9 40000 typ host', sdpMid: '0' };

const fixture = (options: Parameters<typeof fakeCameras>[0] = {}) => {
  const cameras = fakeCameras(options);
  const home = startFakeHome({ commands: cameras.commands });

  const live = createHomeAssistantLive({
    config: async () => ({ url: home.url, token: FAKE_TOKEN }),
    backoff: { first: 20, max: 100 },
    idleMs: 30,
    heartbeatMs: 1000,
  });

  cleanup.push(home.stop, live.close);

  return { cameras, home, live, camera: createHomeCamera({ live }) };
};

test('reads the ICE servers and data channel, and lets the connection go after', async () => {
  const { camera, home } = fixture();

  expect(await camera.config('camera.front_door')).toEqual({
    iceServers: [FAKE_ICE],
    dataChannel: 'dataSendChannel',
  });
  expect(
    home.received.find((message) => message.type === 'camera/webrtc/get_client_config'),
  ).toMatchObject({ entity_id: 'camera.front_door' });
  // Nothing holds Home Assistant open once it answered.
  await eventually(() => home.open() === 0);
});

test("says Home Assistant couldn't set up a camera it refuses", async () => {
  const { camera } = fixture();

  await expect(camera.config('camera.garage')).rejects.toMatchObject({
    code: 'unavailable',
    message: expect.stringContaining('Camera not found'),
  });
});

test('relays an offer: answer and candidates, queued until the session is named', async () => {
  const { camera, cameras } = fixture();
  const heard: FrameCameraEvent[] = [];

  const offer = await camera.offer('camera.front_door', 'v=0 offer', (event) => heard.push(event));

  await eventually(() => heard.length === 2);
  expect(heard).toEqual([
    { event: 'answer', data: { answer: FAKE_ANSWER } },
    { event: 'candidate', data: FAKE_REMOTE_CANDIDATE },
  ]);

  await offer.candidate(LOCAL);
  // The end of gathering isn't sent on.
  await offer.candidate({ candidate: '', sdpMid: '0', sdpMLineIndex: 0 });
  expect(cameras.candidates).toEqual([{ session: 'S1', candidate: LOCAL }]);

  offer.close();
  await eventually(() => cameras.closed.includes('S1'));
  expect(heard.some((event) => event.event === 'closed')).toBe(false);
});

test('holds candidates the frame sends before Home Assistant names the session', async () => {
  const { camera, cameras } = fixture({ nameLater: true });
  const offer = await camera.offer('camera.front_door', 'v=0 offer', () => {});

  // Sent with nulls, as RTCIceCandidate.toJSON() writes them; Home Assistant gets only what's known.
  await offer.candidate({ ...LOCAL, sdpMLineIndex: null, usernameFragment: null });
  expect(cameras.candidates).toEqual([]);

  cameras.name();
  await eventually(() => cameras.candidates.length === 1);
  expect(cameras.candidates).toEqual([{ session: 'S1', candidate: LOCAL }]);
  offer.close();
});

test('forwards camera errors and says closed when Home Assistant goes away', async () => {
  const { camera, cameras, home } = fixture({ answer: false });
  const heard: FrameCameraEvent[] = [];

  await camera.offer('camera.front_door', 'v=0 offer', (event) => heard.push(event));
  cameras.push({ type: 'error', code: 'webrtc_offer_failed', message: 'Nest said no' });
  await eventually(() => heard.length === 1);

  home.drop();
  await eventually(() => heard.length === 2);
  expect(heard).toEqual([
    { event: 'error', data: { code: 'webrtc_offer_failed', message: 'Nest said no' } },
    { event: 'closed', data: { reason: 'home-assistant' } },
  ]);
});
