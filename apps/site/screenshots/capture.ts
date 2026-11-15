// Takes the docs' and the site's screenshots from the demo: `bun run --cwd apps/site screenshots`.
// It starts throwaway demos at the demo's fixed instant, one fresh for setup, one seeded for the
// docs and another seeded for the site's own shots (./site.ts), and the wall frame's stand-in Visor
// for the frame's (./frame.ts), and writes WebP files under src:
// the docs' to assets/screenshots, the site's where its pages import them. Pass shot names to take
// only those.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { encodeExtensionCode } from '@visor/shared/browser-extension';
import { DashboardSchema } from '@visor/shared/dashboard';
import { chromeExecutable } from '@visor/testing/chrome';
import { type Browser, chromium, type Page } from 'playwright';
import sharp from 'sharp';

import { FRAME_SHOTS, FRAME_VIEW, type FrameShots, startFrameShots } from './frame';
import { type Demo, DEMO_NOW, type Shot, visible } from './shot';
import { SITE_SHOTS } from './site';
import { takeTerminal } from './terminal';

const OUT = join(import.meta.dirname, '../src');
const APPS = join(import.meta.dirname, '../..');
const CHECKOUT = join(APPS, '..');
const VIEW = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };

// A made-up connection code, so no picture shows one a demo really issued.
const FAKE_EXTENSION_CODE = encodeExtensionCode({
  origin: 'http://127.0.0.1:3141',
  claim: 'a'.repeat(43),
});

const continueTo = (steps: number, heading: string) => async (page: Page) => {
  for (let step = 0; step < steps; step += 1)
    await page.getByRole('button', { name: 'Continue' }).click();

  await page.getByRole('heading', { name: heading }).waitFor();
};

const settings = (section: string, text: string): Shot => ({
  name: `settings-${section}`,
  demo: 'seeded',
  path: () => `/settings/${section}`,
  prepare: (page) => visible(page, text),
});

const SHOTS: Shot[] = [
  {
    name: 'setup-welcome',
    demo: 'fresh',
    path: () => '/',
    prepare: (page) => page.getByRole('heading', { name: 'Welcome to Visor' }).waitFor(),
  },
  {
    name: 'setup-models',
    demo: 'fresh',
    path: () => '/',
    prepare: continueTo(2, 'Connect a model'),
  },
  {
    name: 'setup-tools',
    demo: 'fresh',
    path: () => '/',
    prepare: continueTo(3, 'Check your tools'),
  },
  {
    name: 'setup-jira',
    demo: 'fresh',
    path: () => '/',
    prepare: async (page) => {
      await continueTo(4, 'Connect Jira')(page);
      await visible(page, 'Connected to Jira');
      await page.getByRole('button', { name: 'Continue' }).click();
      await page.locator('.setup-jira-board', { hasText: 'TEST Sprint board' }).click();
      await page.getByRole('button', { name: 'Continue' }).click();
      await visible(page, 'Ends the ticket');
    },
  },
  {
    name: 'setup-work',
    demo: 'fresh',
    path: () => '/',
    prepare: async (page) => {
      await continueTo(4, 'Connect Jira')(page);
      await page.getByRole('button', { name: 'Skip Jira' }).click();
      await continueTo(1, 'Where you work')(page);
    },
  },
  settings('models', 'Default model'),
  {
    name: 'settings-models-picker',
    demo: 'seeded',
    path: () => '/settings/models',
    // Anthropic narrowed to the models chosen, with Haiku turned off. React Aria hides the inputs,
    // so this clicks their labels.
    prepare: async (page) => {
      await page
        .getByRole('radiogroup', { name: 'anthropic models in the picker' })
        .locator('label', { hasText: 'Only chosen' })
        .click();

      const haiku = 'Show Claude Haiku 5.5 (anthropic) in the picker';

      await page.locator('label', { has: page.getByRole('switch', { name: haiku }) }).click();
      await page.getByRole('switch', { name: haiku, checked: false }).waitFor();
      await page
        .locator('[data-setting-id="models.picker"]')
        .evaluate((section) => section.scrollIntoView({ block: 'start' }));
    },
  },
  settings('github', 'Only mine'),
  settings('projects', 'Worktree folder'),
  settings('workflow', 'Default mode for new tasks'),
  { ...settings('jira', 'Project keys Visor links'), realClock: true },
  {
    name: 'settings-jira-workflow',
    demo: 'seeded',
    path: () => '/settings/jira',
    prepare: async (page) => {
      await visible(page, 'Ends the ticket');
      await page.locator('#jira-workflow').scrollIntoViewIfNeeded();
    },
    realClock: true,
  },
  {
    name: 'settings-browser-extension',
    demo: 'seeded',
    path: () => '/settings/browser-extension',
    prepare: async (page) => {
      await page.route('**/api/browser-extension/pairings', async (route) => {
        if (route.request().method() !== 'POST') return route.fallback();

        const response = await route.fetch();
        const issued: Record<string, unknown> = await response.json();

        await route.fulfill({ response, json: { ...issued, code: FAKE_EXTENSION_CODE } });
      });
      await page.getByRole('button', { name: 'Generate connection code' }).click();
      await visible(page, /Paste it into the Chrome extension/);
    },
    realClock: true,
  },
  {
    name: 'needs-you',
    demo: 'seeded',
    path: () => '/',
    prepare: (page) => visible(page, 'Needs you'),
  },
  {
    name: 'new-chat',
    demo: 'seeded',
    path: () => '/projects',
    prepare: async (page) => {
      await page.getByRole('button', { name: 'New chat' }).first().click();
      await visible(page, 'In the folder');
    },
  },
  {
    name: 'conversation',
    demo: 'seeded',
    path: () => '/development/TEST-428',
    prepare: (page) => page.getByRole('button', { name: 'Start Branch' }).waitFor(),
  },
  {
    name: 'projects',
    demo: 'seeded',
    path: () => '/projects',
    prepare: (page) => visible(page, 'test-chambers'),
  },
  {
    name: 'board',
    demo: 'seeded',
    path: () => '/board',
    prepare: (page) => visible(page, 'Backlog'),
  },
  {
    name: 'github',
    demo: 'seeded',
    path: () => '/github',
    prepare: (page) => visible(page, 'Show saved carts'),
    realClock: true,
  },
  {
    name: 'jira',
    demo: 'seeded',
    path: () => '/jira',
    prepare: (page) => visible(page, 'Send a welcome email'),
    realClock: true,
  },
  {
    name: 'jira-boards',
    demo: 'seeded',
    path: () => '/jira',
    prepare: async (page) => {
      await page.locator('.jira-board-chip').click();
      await page.locator('.jira-board-group').first().waitFor();
    },
    realClock: true,
  },
  {
    name: 'review',
    demo: 'seeded',
    path: () => '/github/aperture/test-chambers/pull/124',
    prepare: (page) => visible(page, 'Show saved carts on the account page'),
    realClock: true,
  },
  {
    name: 'code',
    demo: 'seeded',
    path: ({ repository }) =>
      `/code?${new URLSearchParams({ folder: repository, file: 'src/chambers.ts' })}`,
    prepare: (page) => visible(page, 'chamberStatus'),
  },
  {
    name: 'calendar',
    demo: 'seeded',
    path: () => '/calendar',
    prepare: (page) => visible(page, 'March'),
  },
];

const freePort = () => {
  const server = Bun.serve({ port: 0, fetch: () => new Response() });
  const { port } = server;

  void server.stop(true);

  return port;
};

const waitForBanner = async (stream: ReadableStream<Uint8Array>) => {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let seen = '';

  while (!/Visor demo: http/.test(seen)) {
    const { done, value } = await reader.read();

    if (done) throw new Error(`The demo stopped before it served:\n${seen}`);

    seen += decoder.decode(value, { stream: true });
  }

  // Keeps reading so the demo never blocks on a full pipe.
  void (async () => {
    while (!(await reader.read()).done);
  })();
};

/** Waits until nothing in the demo runs and two looks agree, so its scripted work has stopped. */
const settle = async (origin: string) => {
  let previous = '';

  for (let attempt = 0; attempt < 90; attempt += 1) {
    const response = await fetch(`${origin}/api/dashboard`);

    if (!response.ok) throw new Error(`The demo's dashboard answered ${response.status}.`);

    const dashboard = DashboardSchema.parse(await response.json());
    const items = [...dashboard.tickets, ...(dashboard.chats ?? [])];
    const state = JSON.stringify(
      items.map(({ key, status, updatedAt }) => [key, status, updatedAt]),
    );

    if (state === previous && !items.some(({ status }) => status === 'running'))
      return dashboard.projects?.find(({ name }) => name === 'test-chambers')?.path ?? '';

    previous = state;
    await Bun.sleep(2_000);
  }

  throw new Error('The demo was still running its tickets and chats.');
};

const startDemo = async (kind: Exclude<Shot['demo'], 'frame'>): Promise<Demo> => {
  const port = freePort();

  const child = Bun.spawn(
    [
      'bun',
      '--no-env-file',
      'src/dev-demo.ts',
      '--no-open',
      `--now=${DEMO_NOW}`,
      `--port=${port}`,
      // No Chrome for the demo's browser tools, as in the end-to-end run.
      '--no-chrome',
      ...(kind === 'fresh' ? ['--fresh'] : []),
      // The site's machines shot hands a chat to the demo's stand-in second Visor.
      ...(kind === 'site' ? ['--linked'] : []),
    ],
    {
      cwd: join(APPS, 'app'),
      env: { ...process.env, TZ: 'UTC' },
      stdout: 'pipe',
      stderr: 'inherit',
    },
  );

  // Ctrl-C's signal lets the demo delete its data.
  const stop = async () => {
    child.kill('SIGINT');
    await child.exited;
  };

  try {
    await waitForBanner(child.stdout);

    const origin = `http://127.0.0.1:${port}`;

    return { origin, repository: kind === 'fresh' ? '' : await settle(origin), stop };
  } catch (error) {
    await stop();
    throw error;
  }
};

/** The demo's folders sit in this machine's temp folder and checkout; the pictures show generic ones. */
const scrub = (page: Page) =>
  page.evaluate((checkout) => {
    const swaps: [RegExp, string][] = [
      [new RegExp(checkout.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '~/visor'],
      [/\S*\/visor-demo-\w+\/home/g, '~'],
      [/\S*\/visor-demo-\w+/g, '~'],
    ];

    const swap = (text: string) =>
      swaps.reduce((result, [pattern, replacement]) => result.replace(pattern, replacement), text);

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);

    for (let node = walker.nextNode(); node; node = walker.nextNode())
      if (node.nodeValue) node.nodeValue = swap(node.nodeValue);

    for (const field of document.querySelectorAll('input, textarea'))
      if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)
        field.value = swap(field.value);
  }, CHECKOUT);

const save = async (file: string, png: Buffer) => {
  await sharp(png)
    .resize({ width: 1600, withoutEnlargement: true })
    .webp({ quality: 82 })
    .toFile(join(OUT, file));
  console.log(`  ${file}`);
};

const take = async (browser: Browser, demo: Demo, shot: Shot) => {
  const context = await browser.newContext({
    ...(shot.screen === 'frame' ? FRAME_VIEW : VIEW),
    baseURL: demo.origin,
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    timezoneId: 'UTC',
  });

  const page = await context.newPage();

  if (!shot.realClock) await page.clock.setFixedTime(shot.now ?? DEMO_NOW);

  try {
    await page.goto(shot.path(demo));

    // The frame's page is its own small app, which never hydrates.
    if (shot.demo !== 'frame')
      await page.locator('html[data-hydrated]').waitFor({ state: 'attached' });

    await shot.prepare?.(page, demo);
    // Skeletons hold the place of what's still loading, like a chip's Jira status.
    await page.waitForFunction(
      () => ![...document.querySelectorAll('.bone')].some((bone) => bone.checkVisibility()),
    );
    // Event streams keep the network busy, so wait for the pictures and fonts instead.
    await page.waitForFunction(() => [...document.images].every((image) => image.complete));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    await scrub(page);
    await save(shot.file ?? `assets/screenshots/${shot.name}.webp`, await page.screenshot());
  } finally {
    await context.close();
  }
};

/** The extension's popup as it first opens: a pasted code and Chrome's access step to approve. */
const takePopup = async (browser: Browser) => {
  const build = Bun.spawn(['bun', 'run', 'build'], {
    cwd: join(APPS, 'browser-extension'),
    stdout: 'ignore',
    stderr: 'inherit',
  });

  if ((await build.exited) !== 0) throw new Error('The extension build failed.');

  const dist = join(APPS, 'browser-extension/dist');

  const context = await browser.newContext({
    viewport: { width: 400, height: 600 },
    deviceScaleFactor: 2,
    colorScheme: 'dark',
    reducedMotion: 'reduce',
  });

  const page = await context.newPage();

  await page.route('http://popup.test/**', (route) =>
    route.fulfill({ path: join(dist, new URL(route.request().url()).pathname) }),
  );
  // The worker's first answers, before anything is paired or allowed.
  await page.addInitScript(() => {
    const replies: Record<string, unknown> = {
      'pair-status': { ok: true, pairing: null },
      'pair-draft': { ok: true, draft: null, connecting: false },
    };

    const chrome: unknown = Reflect.get(window, 'chrome');

    Reflect.set(window, 'chrome', {
      ...(typeof chrome === 'object' ? chrome : {}),
      permissions: { contains: async () => false, request: async () => false },
      tabs: {
        query: async () => [{ id: 7, url: 'https://example.com/' }],
        onRemoved: { addListener: () => {}, removeListener: () => {} },
        onUpdated: { addListener: () => {}, removeListener: () => {} },
      },
      runtime: {
        sendMessage: async (command: { action: string; code?: string }) =>
          command.action === 'save-draft'
            ? { ok: true, draft: { code: command.code, error: null }, connecting: false }
            : (replies[command.action] ?? { ok: true }),
      },
    });
  });

  try {
    await page.goto('http://popup.test/popup.html');
    await page.getByLabel('Connection code').fill(FAKE_EXTENSION_CODE);
    await page.getByRole('button', { name: 'Allow access to 127.0.0.1' }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    await save('assets/screenshots/extension-popup.webp', await page.screenshot());
  } finally {
    await context.close();
  }
};

const only = new Set(process.argv.slice(2));
const wanted = [...SHOTS, ...FRAME_SHOTS, ...SITE_SHOTS].filter(
  ({ name }) => only.size === 0 || only.has(name),
);

await mkdir(join(OUT, 'assets/screenshots'), { recursive: true });

const browser = await chromium.launch({ executablePath: chromeExecutable() });

let frame: FrameShots | undefined;

try {
  if (wanted.some((shot) => shot.demo === 'frame' || shot.usesFrame)) {
    console.log("Starting the frame's server…");
    frame = await startFrameShots(DEMO_NOW);
  }

  for (const kind of ['fresh', 'seeded', 'site', 'frame'] as const) {
    const shots = wanted.filter(({ demo }) => demo === kind);

    if (shots.length === 0) continue;

    console.log(`Starting the ${kind} demo…`);

    // The frame's shots need no demo of the app, only the frame's own server.
    const demo: Demo =
      kind === 'frame'
        ? { origin: frame?.origin ?? '', repository: '', stop: async () => {} }
        : await startDemo(kind);

    try {
      for (const shot of shots) await take(browser, { ...demo, frame }, shot);
    } finally {
      await demo.stop();
    }
  }

  if (only.size === 0 || only.has('extension-popup')) await takePopup(browser);

  // The terminal UI draws from the CLI's fixtures, with no demo behind it.
  if (only.size === 0 || only.has('terminal'))
    await save('media/terminal.webp', await takeTerminal(browser));
} finally {
  await frame?.stop();
  await browser.close();
}
