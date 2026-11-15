// The wall frame's screenshots, for its docs and the site's bento. The frame's own shots come from the
// frame's stand-in Visor (apps/frame/shots.ts) with the Enrichment Center's made-up sections; Settings,
// Frame and its Screens editor come from the seeded demo, answered with the same sections, so both
// show one frame full of things without anyone's real home, photos or servers.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  FRAME_API_PATH,
  type FrameAlbum,
  FrameAlbumSchema,
  type FrameEntityCatalog,
  FrameEntityCatalogSchema,
  type FrameSettingsView,
  FrameSettingsViewSchema,
} from '@visor/shared/frame';
import { FrameVacuumMapSchema } from '@visor/shared/frame-vacuum';
import type { Page, Route } from 'playwright';

import { type Demo, type Shot, visible } from './shot';

const FRAME = join(import.meta.dirname, '../../frame');

/** The frame's screen, at twice its pixels so the WebP stays sharp at 1600 wide. */
export const FRAME_VIEW = {
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 2,
  hasTouch: true,
};

/** What apps/frame/shots.ts writes beside its server: the sections and Settings, Frame's answers. */
type FrameShotData = {
  sections: Record<string, unknown>;
  settings: FrameSettingsView;
  catalog: FrameEntityCatalog;
  albums: FrameAlbum[];
};

const parseShotData = (raw: Record<string, unknown>): FrameShotData => {
  const { sections, settings, catalog, albums } = raw;

  if (typeof sections !== 'object' || sections === null || !Array.isArray(albums))
    throw new Error("The frame's shot data has no sections or albums.");

  return {
    sections: Object.fromEntries(Object.entries(sections)),
    settings: FrameSettingsViewSchema.parse(settings),
    catalog: FrameEntityCatalogSchema.parse(catalog),
    albums: albums.map((album) => FrameAlbumSchema.parse(album)),
  };
};

export type FrameShots = {
  origin: string;
  /** The frame's page, with the fragment that pairs it. */
  url: string;
  data: FrameShotData;
  stop: () => Promise<void>;
};

const run = async (command: string[], cwd: string) => {
  const child = Bun.spawn(command, { cwd, stdout: 'ignore', stderr: 'inherit' });

  if ((await child.exited) !== 0) throw new Error(`${command.join(' ')} failed in ${cwd}.`);
};

const readLine = async (stream: ReadableStream<Uint8Array>, pattern: RegExp) => {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let seen = '';

  for (;;) {
    const match = pattern.exec(seen);

    if (match) {
      // Keeps reading so the server never blocks on a full pipe.
      void (async () => {
        while (!(await reader.read()).done);
      })();

      return match;
    }

    const { done, value } = await reader.read();

    if (done) throw new Error(`The frame's server stopped before it served:\n${seen}`);

    seen += decoder.decode(value, { stream: true });
  }
};

/** Builds the frame's page and serves it with the Enrichment Center's sections, dated `now`. */
export const startFrameShots = async (now: string): Promise<FrameShots> => {
  await run(['bun', 'run', 'build'], FRAME);

  const folder = await mkdtemp(join(tmpdir(), 'visor-frame-shots-'));
  const file = join(folder, 'data.json');

  const child = Bun.spawn(['bun', 'shots.ts', `--now=${now}`, `--data=${file}`], {
    cwd: FRAME,
    env: { ...process.env, TZ: 'UTC' },
    stdout: 'pipe',
    stderr: 'inherit',
  });

  const stop = async () => {
    child.kill('SIGINT');
    await child.exited;
    await rm(folder, { recursive: true, force: true });
  };

  try {
    const [, url = ''] = await readLine(child.stdout, /Frame shots: (\S+)/);
    const raw: Record<string, unknown> = await Bun.file(file).json();
    const data = parseShotData(raw);

    return { origin: new URL(url).origin, url, data, stop };
  } catch (error) {
    await stop();
    throw error;
  }
};

const shotsOf = (demo: Demo) => {
  if (!demo.frame) throw new Error("This shot needs the frame's server, which isn't running.");

  return demo.frame;
};

// The made-up map's rooms, named for the Enrichment Center rather than a house.
const ROOMS: Record<string, string> = {
  Kitchen: 'Break Room',
  'Living Room': 'Test Chamber',
  Office: 'Lab',
  Hall: 'Elevator',
};

const portalMap = async (route: Route) => {
  const response = await route.fetch();
  const map = FrameVacuumMapSchema.parse(await response.json());

  await route.fulfill({
    response,
    json: {
      ...map,
      rooms: map.rooms.map((room) => ({ ...room, name: ROOMS[room.name] ?? room.name })),
    },
  });
};

/**
 * The browser's peer connection, faked as the frame's camera tests fake it: it connects at once and
 * plays Test Chamber 19's picture as the camera's video, so the camera card shows one.
 */
const chamberCamera = (photo: string) => {
  class ChamberPeer extends EventTarget {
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
      return { type: 'offer', sdp: 'v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n' };
    }

    async setLocalDescription(offer: { sdp: string }) {
      this.localDescription = offer;
    }

    async setRemoteDescription() {
      const canvas = document.createElement('canvas');
      const image = new Image();

      canvas.width = 1280;
      canvas.height = 800;
      image.src = photo;
      await image.decode();

      const draw = canvas.getContext('2d');

      // A stream sends only frames drawn after it starts, so keep drawing.
      setInterval(() => draw?.drawImage(image, 0, 0, 1280, 800), 100);

      const [track] = canvas.captureStream(10).getVideoTracks();

      this.connectionState = 'connected';
      this.onconnectionstatechange?.();

      if (track) this.ontrack?.({ track });
    }

    async addIceCandidate() {}

    async getStats() {
      return new Map();
    }

    close() {
      this.connectionState = 'closed';
    }
  }

  Object.defineProperty(window, 'RTCPeerConnection', { value: ChamberPeer });
};

/** Wakes the frame from its photos and opens a tab. */
const openTab = async (page: Page, tab: string) => {
  await page.locator('.slide.is-front').waitFor();
  await page.getByRole('button', { name: 'Show today' }).click();
  await page.getByRole('button', { name: tab, exact: true }).click();
  await page
    .getByRole('button', { name: tab, exact: true })
    .and(page.locator('[aria-current="page"]'))
    .waitFor();
};

const frameShot = (name: string, prepare: (page: Page) => Promise<void>, file?: string): Shot => ({
  name,
  demo: 'frame',
  screen: 'frame',
  ...(file ? { file } : {}),
  path: (demo) => shotsOf(demo).url,
  prepare: async (page) => {
    // Set before the page loads again, so the camera's view, a frame of its own, has it too.
    await page.addInitScript(chamberCamera, `${FRAME_API_PATH}/photos/chamber-cam`);
    await page.reload();
    await prepare(page);
  },
});

const tabShot = (name: string, tab: string, ready: string, file?: string) =>
  frameShot(
    name,
    async (page) => {
      await openTab(page, tab);
      await visible(page, ready);
    },
    file,
  );

// Settings, Frame reads these routes and the frame's stream; the seeded demo has no frame to show.
const answerSettings = async (page: Page, { origin, data }: FrameShots) => {
  const events = Object.entries(data.sections)
    .map(([name, value]) => `event: ${name}\ndata: ${JSON.stringify(value)}\n\n`)
    .join('');

  await page.route('**/api/frame-settings', (route) => route.fulfill({ json: data.settings }));
  await page.route('**/api/frame-settings/entities', (route) =>
    route.fulfill({ json: data.catalog }),
  );
  await page.route('**/api/frame-settings/albums', (route) =>
    route.fulfill({ json: { albums: data.albums } }),
  );
  // An hour before the editor's stream tries again, so it reads the sections once.
  await page.route(`**${FRAME_API_PATH}/stream`, (route) =>
    route.fulfill({
      headers: { 'content-type': 'text/event-stream' },
      body: `retry: 3600000\n\n${events}`,
    }),
  );
  await page.route(`**${FRAME_API_PATH}/photos/**`, async (route) => {
    const photo = await fetch(`${origin}${new URL(route.request().url()).pathname}`, {
      headers: { cookie: 'visor_owner=fixture-owner' },
    });

    if (!photo.ok) throw new Error(`The frame's server answered ${photo.status} for a photo.`);

    await route.fulfill({
      status: photo.status,
      contentType: photo.headers.get('content-type') ?? 'image/svg+xml',
      body: Buffer.from(await photo.arrayBuffer()),
    });
  });
};

const settingsShot = (name: string, path: string, ready: (page: Page) => Promise<void>): Shot => ({
  name,
  demo: 'seeded',
  usesFrame: true,
  path: () => path,
  prepare: async (page, demo) => {
    await answerSettings(page, shotsOf(demo));
    // The routes answer only once set, so load the page again behind them.
    await page.reload();
    await page.locator('html[data-hydrated]').waitFor({ state: 'attached' });
    await ready(page);
  },
});

export const FRAME_SHOTS: Shot[] = [
  frameShot('frame-photos', (page) => page.locator('.slide.is-front').waitFor()),
  tabShot('frame-today', 'Today', 'Needs you'),
  tabShot('frame-home', 'Home', 'Relaxation Vault'),
  tabShot('frame-weather', 'Weather', 'Next 12 hours'),
  tabShot('frame-servers', 'Servers', 'turret-farm'),
  frameShot('frame-vacuum', async (page) => {
    await page.route(`**${FRAME_API_PATH}/home/vacuum-map/**`, portalMap);
    await openTab(page, 'Home');
    // The cleanup bot is on Home's second page: a swipe across the cards.
    await page.mouse.move(1000, 500);
    await page.mouse.down();
    await page.mouse.move(300, 500, { steps: 8 });
    await page.mouse.up();
    await page.getByRole('button', { name: 'Cleanup Bot settings' }).click();
    await visible(page, 'Break Room');
  }),
  {
    // A frame turns its backlight down at night; in a browser the page dims itself instead, under
    // a black cover that would leave the picture almost black.
    ...frameShot('frame-night', async (page) => {
      await page.locator('.night').waitFor();
      await page.addStyleTag({ content: '.screen-dim { display: none; }' });
    }),
    now: '2036-03-03T23:12:00Z',
  },
  settingsShot('settings-frame', '/settings/frame', (page) => visible(page, 'Aperture Frame 10')),
  // The Frame app card: an APK added, one frame waiting for a tap on Install, the other offline.
  settingsShot('settings-frame-app', '/settings/frame', async (page) => {
    await visible(page, 'Waiting for a tap on Install on the frame.');
    await page
      .locator('[data-setting-id="frame.app"]')
      .evaluate((card) => card.scrollIntoView({ block: 'center' }));
  }),
  settingsShot('frame-screens', '/settings/frame/screens?screen=home', (page) =>
    visible(page, 'Test Chamber 19 Cam'),
  ),
  // The site's bento: the Today tab, a few minutes on from the docs' picture of it, so the two
  // differ and the site's build keeps both.
  {
    ...tabShot('site-frame', 'Today', 'Needs you', 'media/frame.webp'),
    now: '2036-03-03T09:41:00Z',
  },
];
