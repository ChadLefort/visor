import type { Page } from '@playwright/test';
import { DEFAULT_FRAME_LAYOUT } from '@visor/frame-shared/wire/frame';
import type { FrameCard } from '@visor/frame-shared/wire/frame';

import { expect, FRAME_SCREEN, pauseClock, photoShown, test } from '../testing/frame.fixture';
import type { FrameServer } from '../testing/server.fixture';

test.use(FRAME_SCREEN);

const DOOR = 'camera.front_gate_doorbell';

const fakePeer = () => {
  class FakePeer extends EventTarget {
    connectionState = 'new';
    localDescription: { sdp: string } | null = null;
    onicecandidate: ((event: { candidate: unknown }) => void) | null = null;
    ontrack: ((event: { track: MediaStreamTrack }) => void) | null = null;
    onconnectionstatechange: (() => void) | null = null;

    createDataChannel() {
      return {};
    }

    addTransceiver() {
      return {};
    }

    async createOffer() {
      return {
        type: 'offer',
        sdp: 'v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=rtpmap:96 VP8/90000\r\n',
      };
    }

    async setLocalDescription(offer: { sdp: string }) {
      this.localDescription = offer;
      this.onicecandidate?.({
        candidate: {
          candidate: 'candidate:1 1 udp 1 192.0.2.9 40000 typ host',
          sdpMid: '0',
          sdpMLineIndex: 0,
          usernameFragment: null,
        },
      });
    }

    async setRemoteDescription(answer: { sdp: string }) {
      Object.assign(window, { answered: answer.sdp });

      const canvas = document.createElement('canvas');

      canvas.width = 300;
      canvas.height = 400;

      const draw = canvas.getContext('2d');

      setInterval(() => {
        if (!draw) return;

        draw.fillStyle = `hsl(${Date.now() % 360}, 60%, 50%)`;
        draw.fillRect(0, 0, 300, 400);
      }, 100);

      setTimeout(() => {
        this.connectionState = 'connected';
        this.onconnectionstatechange?.();

        const [track] = canvas.captureStream(10).getVideoTracks();

        if (track) this.ontrack?.({ track });
      }, 50);
    }

    async addIceCandidate() {}

    async getStats() {
      return new Map();
    }

    close() {
      this.connectionState = 'closed';
    }
  }

  Object.defineProperty(window, 'RTCPeerConnection', { value: FakePeer });
};

const cameraCard = (
  size: Pick<FrameCard, 'w' | 'h'>,
  extra: Partial<FrameCard> = {},
): FrameCard => ({
  id: 'door',
  kind: 'camera',
  entity: DOOR,
  x: 0,
  y: 1,
  ...size,
  ...extra,
});

const openWithCamera = async (
  page: Page,
  frame: FrameServer,
  openFrame: () => Promise<void>,
  card: FrameCard,
  others: FrameCard[] = [],
) => {
  await page.addInitScript(fakePeer);
  frame.push('layout', {
    ...DEFAULT_FRAME_LAYOUT,
    tabs: [
      { id: 'door', title: 'Door', areaChips: false, pages: [{ cards: [card, ...others] }] },
      ...DEFAULT_FRAME_LAYOUT.tabs,
    ],
  });
  frame.push('cameras', [
    { id: DOOR, name: 'Front Gate Doorbell', motion: new Date(Date.now() - 600_000).toISOString() },
    ...others.map(({ entity }) => ({ id: entity, name: 'Garage' })),
  ]);
  await openFrame();
  await photoShown(page);
};

const open = (frame: FrameServer) => frame.cameraSessions.filter(({ closed }) => !closed);

test('a big camera card plays while its tab shows and lets go 10 s after it hides', async ({
  page,
  frame,
  openFrame,
}) => {
  await page.clock.install();
  await openWithCamera(page, frame, openFrame, cameraCard({ w: 6, h: 6 }, { title: 'Porch' }));
  expect(frame.cameraSessions).toHaveLength(0);

  await page.getByRole('button', { name: 'Show today' }).tap();

  const card = page.getByRole('region', { name: 'Porch' });

  await expect(card.locator('video')).toHaveJSProperty('paused', false);
  await expect(card.getByText('Connecting')).toHaveCount(0);
  expect(open(frame)).toHaveLength(1);
  expect(open(frame)[0]).toMatchObject({ camera: DOOR, candidates: 1 });
  // The camera answered with H.264 alone; the browser is told VP8 too, which keeps its reports on.
  expect(await page.evaluate(() => String(Reflect.get(window, 'answered')))).toContain(
    'a=rtcp-fb:96 transport-cc',
  );

  const fit = await card
    .locator('video')
    .evaluate(
      (video) => `${getComputedStyle(video).objectFit} ${getComputedStyle(video).objectPosition}`,
    );

  expect(fit).toBe('cover 50% 50%');
  expect(
    await card.evaluate((element) =>
      [element.querySelector('.camera-live'), element.querySelector('video')].map(
        (part) => part && getComputedStyle(part).backgroundColor,
      ),
    ),
  ).toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']);

  const [corners, below] = await card.evaluate((element) => {
    const live = element.querySelector('.camera-live');
    const head = element.querySelector('.card-head');

    return [
      live && `${getComputedStyle(live).borderRadius} ${getComputedStyle(live).overflow}`,
      Boolean(
        live && head && live.getBoundingClientRect().top >= head.getBoundingClientRect().bottom,
      ),
    ];
  });

  expect(corners).toBe('12px hidden');
  expect(below).toBe(true);
  await expect(card.getByRole('status', { name: 'Connecting' })).toHaveCount(0);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);

  await pauseClock(page);
  await page.getByRole('button', { name: 'Back to photos' }).tap();
  await expect(page.locator('.header')).toBeHidden();
  await page.clock.runFor(9000);
  expect(open(frame)).toHaveLength(1);
  await page.clock.runFor(1000);
  await expect.poll(() => open(frame).length).toBe(0);
  expect(frame.cameraSessions).toHaveLength(1);
});

test('a small camera card shows its last motion and never connects', async ({
  page,
  frame,
  openFrame,
}) => {
  const garage = 'camera.garage';

  await openWithCamera(page, frame, openFrame, cameraCard({ w: 3, h: 2 }), [
    cameraCard({ w: 6, h: 6 }, { id: 'garage', entity: garage, x: 3, title: 'Garage' }),
  ]);
  await page.getByRole('button', { name: 'Show today' }).tap();

  const card = page.getByRole('region', { name: 'Front Gate Doorbell' });

  await expect(card.getByText(/^Motion /)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Garage' }).locator('video')).toHaveJSProperty(
    'paused',
    false,
  );
  expect(frame.cameraSessions.map(({ camera }) => camera)).toEqual([garage]);
});

test('a ring fills the frame over the photos until a tap, and voice comes first', async ({
  page,
  frame,
  openFrame,
}) => {
  await openWithCamera(page, frame, openFrame, cameraCard({ w: 3, h: 2 }, { title: 'Porch' }));

  frame.ring(DOOR);

  const takeover = page.getByRole('dialog', { name: 'Porch' });

  await expect(takeover.getByText('Someone’s at the front door')).toBeVisible();
  await expect(takeover.locator('video')).toHaveJSProperty('paused', false);
  expect(
    await takeover.locator('video').evaluate((video) => getComputedStyle(video).objectFit),
  ).toBe('contain');

  await page.getByRole('button', { name: 'Back', exact: true }).tap();
  await expect(takeover).toHaveCount(0);
  await expect(page.locator('.slide.is-front')).toHaveCount(1);

  // A satellite in use holds the doorbell back until it's done. The stream keeps its order, so once
  // the thinking after the ring shows, the ring has landed.
  frame.push('voice', { phase: 'listening', at: new Date().toISOString() });
  frame.ring(DOOR);
  frame.push('voice', { phase: 'thinking', at: new Date().toISOString() });
  await expect(page.getByRole('region', { name: 'Visor is thinking' })).toBeVisible();
  await expect(takeover).toHaveCount(0);
  frame.push('voice', { phase: 'idle', at: new Date().toISOString() });
  await expect(takeover).toBeVisible();
});

test('a ring goes back on its own after a minute', async ({ page, frame, openFrame }) => {
  await page.clock.install();
  await openWithCamera(page, frame, openFrame, cameraCard({ w: 3, h: 2 }));

  frame.ring(DOOR);
  await expect(page.getByRole('dialog', { name: 'Front Gate Doorbell' })).toBeVisible();
  await page.clock.runFor(61_000);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test("the native frame's embedded view shows only the video, on what's behind the page", async ({
  page,
  frame,
  openFrame,
}) => {
  await openWithCamera(page, frame, openFrame, cameraCard({ w: 6, h: 6 }));
  await page.goto(`${frame.origin}/frame/camera/${DOOR}?embed=ring`);

  await expect(page.locator('video')).toHaveJSProperty('paused', false);
  await expect(page.getByRole('button', { name: 'Close' })).toHaveCount(0);
  expect(await page.locator('video').evaluate((video) => getComputedStyle(video).objectFit)).toBe(
    'contain',
  );
  await expect(page.locator('.camera-status')).toHaveCount(0);
  expect(open(frame)).toHaveLength(1);

  const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);

  expect(background).toBe('rgba(0, 0, 0, 0)');
});

test("the embedded view fits a card's small window, not the frame's 1280 by 800 stage", async ({
  page,
  frame,
  openFrame,
}) => {
  await openWithCamera(page, frame, openFrame, cameraCard({ w: 5, h: 6 }));
  await page.setViewportSize({ width: 360, height: 400 });
  await page.goto(`${frame.origin}/frame/camera/${DOOR}?embed=card`);

  const video = page.locator('video');

  await expect(video).toHaveJSProperty('paused', false);
  expect(await video.boundingBox()).toEqual({ x: 0, y: 0, width: 360, height: 400 });
  expect(await video.evaluate((element) => getComputedStyle(element).objectFit)).toBe('cover');

  const corners = () =>
    page.evaluate(() => {
      const view = document.querySelector('.camera');

      return view && `${getComputedStyle(view).borderRadius} ${getComputedStyle(view).overflow}`;
    });

  expect(await corners()).toBe('12px hidden');
  await expect(page.getByRole('status', { name: 'Connecting' })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('embedded-card.png') });
  await page.evaluate(() => {
    document.documentElement.dataset.fit = 'contain';
  });
  expect(await video.evaluate((element) => getComputedStyle(element).objectFit)).toBe('contain');
  expect(await corners()).toBe('0px visible');
  expect(await video.getAttribute('poster')).toMatch(/^data:image\/gif/);
});

test('The mascot scans while the camera connects and stops once its first frame shows', async ({
  page,
  frame,
  openFrame,
}) => {
  await openWithCamera(page, frame, openFrame, cameraCard({ w: 6, h: 6 }));
  await page.addInitScript(() => {
    // oxlint-disable-next-line typescript/no-deprecated -- overwrites the method, which the rule reads as its old callback overload
    RTCPeerConnection.prototype.setRemoteDescription = async () => {};
  });
  await page.goto(`${frame.origin}/frame/camera/${DOOR}?embed=card`);

  const loader = page.getByRole('status', { name: 'Connecting' });

  await expect(loader.locator('.mascot-pupil')).toHaveCount(1);
  expect(
    await page.evaluate(() =>
      ['html', 'body', '#root', '.camera', '.camera-waiting', 'video'].map((selector) => {
        const element = document.querySelector(selector);

        return element && getComputedStyle(element).backgroundColor;
      }),
    ),
  ).toEqual(Array(6).fill('rgba(0, 0, 0, 0)'));
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(1);
  expect(
    await page.evaluate(() =>
      document
        .getAnimations()
        .flatMap((animation) =>
          animation.effect instanceof KeyframeEffect
            ? animation.effect.getKeyframes().flatMap((frame) => Object.keys(frame))
            : [],
        ),
    ),
  ).not.toContain('opacity');
});

test("the web card's loader scans on the card's own surface", async ({
  page,
  frame,
  openFrame,
}) => {
  await page.addInitScript(() => {
    // Set up after the fake peer: this camera never connects, so the card stays loading.
    addEventListener('DOMContentLoaded', () => {
      // oxlint-disable-next-line typescript/no-deprecated -- overwrites the method, which the rule reads as its old callback overload
      RTCPeerConnection.prototype.setRemoteDescription = async () => {};
    });
  });
  await openWithCamera(page, frame, openFrame, cameraCard({ w: 6, h: 6 }, { title: 'Porch' }));
  await page.getByRole('button', { name: 'Show today' }).tap();

  const card = page.getByRole('region', { name: 'Porch' });

  await expect(card.getByRole('status', { name: 'Connecting' })).toBeVisible();
  await card.screenshot({ path: test.info().outputPath('loading-card.png') });

  const [surface, live] = await card.evaluate((element) => [
    getComputedStyle(element).backgroundColor,
    getComputedStyle(element.querySelector('.camera-live') ?? element).backgroundColor,
  ]);

  expect(live).toBe('rgba(0, 0, 0, 0)');
  expect(surface).not.toBe('rgba(0, 0, 0, 0)');
});

const SHOTS = process.env.FRAME_SHEETS;

test("a camera card's arrow opens the camera with today's rings and motion and its doorbell's settings", async ({
  page,
  frame,
  openFrame,
}) => {
  await openWithCamera(page, frame, openFrame, cameraCard({ w: 6, h: 6 }, { title: 'Porch' }));
  await page.getByRole('button', { name: 'Show today' }).tap();
  await page.getByRole('button', { name: 'Porch settings' }).tap();

  await expect(page.getByRole('heading', { name: 'Porch', level: 1 })).toBeVisible();
  await expect(page.locator('.camera-detail-video video')).toHaveJSProperty('paused', false);

  const today = page.getByRole('region', { name: 'Today' });

  await expect(today.getByRole('listitem')).toHaveText([/Motion/, /Someone rang/, /Motion/]);
  await expect(page.getByRole('region', { name: 'Last motion' })).not.toContainText('Not yet');
  await expect(page.getByRole('region', { name: 'Last ring' })).toContainText('Not yet');

  if (SHOTS) await page.screenshot({ path: `${SHOTS}/camera-detail.png` });

  const fill = page.getByRole('switch', { name: 'Fill the frame when the doorbell rings' });

  await expect(fill).toHaveAttribute('aria-checked', 'true');
  await fill.tap();
  await expect(fill).toHaveAttribute('aria-checked', 'false');
  await expect
    .poll(() =>
      frame.calls.filter(({ path }) => path.endsWith('/settings')).map(({ body }) => body),
    )
    .toEqual([{ ring: false }]);

  frame.push('layout', {
    ...DEFAULT_FRAME_LAYOUT,
    tabs: [
      {
        id: 'door',
        title: 'Door',
        areaChips: false,
        pages: [{ cards: [cameraCard({ w: 6, h: 6 }, { title: 'Porch', ring: false })] }],
      },
      ...DEFAULT_FRAME_LAYOUT.tabs,
    ],
  });
  await expect(fill).toHaveAttribute('aria-checked', 'false');

  const quiet = page.getByRole('switch', { name: 'Quiet rings for an hour' });

  await quiet.tap();
  frame.push('cameras', [
    {
      id: DOOR,
      name: 'Front Gate Doorbell',
      quiet: new Date(Date.now() + 3_600_000).toISOString(),
    },
  ]);
  await expect(quiet).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText(/^Until /)).toBeVisible();

  frame.failNext(`/camera/${DOOR}/settings`);
  await quiet.tap();
  await expect(page.getByText("Couldn't change Quiet rings. It stays as it was.")).toBeVisible();
  await expect(quiet).toHaveAttribute('aria-checked', 'true');

  await page.getByRole('button', { name: 'Back to Home' }).tap();
  await expect(page.getByRole('region', { name: 'Porch' })).toBeVisible();
});
