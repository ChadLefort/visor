import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { encodeExtensionCode } from '@visor/shared/browser/browser-extension';
import { DashboardSchema } from '@visor/shared/home/dashboard';
import { viewById } from '@visor/shared/navigation/views';
import { conversationPage } from '@visor/shared/navigation/web-shell';
import { chromeExecutable } from '@visor/testing/browser/chrome';
import { DEMO_NOW } from '@visor/testing/demo/demo-clock';
import { DEMO_IDLE, demoBannerPattern } from '@visor/testing/demo/demo-output';
import { chromium } from 'playwright';
import type { Browser, Page } from 'playwright';
import sharp from 'sharp';
import * as z from 'zod/mini';

import { FRAME_SHOTS, FRAME_VIEW, startFrameShots } from './frame';
import type { FrameShots } from './frame';
import { readLine, visible } from './shot';
import type { Demo, Shot } from './shot';

const OUT = join(import.meta.dirname, '../src');
const APPS = join(import.meta.dirname, '../..');
const CHECKOUT = join(APPS, '..');
const VIEW = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };

const UNREACHABLE_CHROME = 'http://127.0.0.1:9';

const FAKE_EXTENSION_CODE = encodeExtensionCode({
  origin: 'http://127.0.0.1:3141',
  claim: 'a'.repeat(43),
});

const hydrated = (page: Page) => page.locator('html[data-hydrated]').waitFor({ state: 'attached' });

const continueTo = (steps: number, heading: string) => async (page: Page) => {
  for (let step = 0; step < steps; step += 1) {
    await page.getByRole('button', { name: 'Continue' }).click();
  }

  await page.getByRole('heading', { name: heading }).waitFor();
};

const fillJiraLogin = async (page: Page) => {
  await page.getByLabel('Jira address').fill('jira.aperture.example');
  await page.getByLabel('Email').fill('chell@aperture.example');
  await page.getByLabel('API token').fill('the-cake-is-a-lie-fixture');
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
    name: 'setup-jira-connect',
    demo: 'fresh',
    path: () => '/',
    prepare: async (page) => {
      await continueTo(5, 'Connect Jira')(page);
      await fillJiraLogin(page);
    },
  },
  {
    name: 'setup-jira',
    demo: 'fresh',
    path: () => '/',
    prepare: async (page) => {
      await continueTo(5, 'Connect Jira')(page);
      await fillJiraLogin(page);
      await page.getByRole('button', { name: 'Connect', exact: true }).click();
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
    prepare: continueTo(4, 'Where you work'),
  },
  settings('models', 'Default model'),
  {
    name: 'settings-models-picker',
    demo: 'seeded',
    path: () => '/settings/models',
    // React Aria hides the inputs, so click their labels.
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
  settings('projects', 'Clone directory'),
  settings('workflow', 'Default mode for new tasks'),
  {
    name: 'settings-stages',
    demo: 'seeded',
    path: () => '/settings/stages',
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Fit to view' }).click();
      await visible(page, 'Needs PR');
    },
  },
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
        if (route.request().method() !== 'POST') {
          return route.fallback();
        }

        const response = await route.fetch();
        const issued = z.looseObject({}).safeParse(await response.json());

        await route.fulfill({
          response,
          json: { ...issued.data, code: FAKE_EXTENSION_CODE },
        });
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
    path: () => viewById('work').path,
    prepare: async (page) => {
      await page.getByRole('button', { name: 'New chat in test-chambers' }).click();
      await page.getByRole('button', { name: 'Where Visor edits: In the directory' }).click();
      await page.getByRole('menuitemradio', { name: 'New worktree' }).waitFor();
    },
  },
  {
    name: 'conversation',
    demo: 'seeded',
    path: () => conversationPage('work', 'TEST-428'),
    prepare: (page) => page.getByRole('button', { name: 'Start Publish' }).waitFor(),
  },
  {
    name: 'projects',
    demo: 'seeded',
    path: () => viewById('work').path,
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Add a project' }).click();
      await page.getByRole('button', { name: 'Choose a repository' }).waitFor();
    },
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
  // Starts runs in the demo, so it comes after the shots that show its chats.
  {
    name: 'runs',
    demo: 'seeded',
    path: () => '/settings/browser',
    prepare: async (page) => {
      await page.locator('input[name="chromeEndpoint"]').fill(UNREACHABLE_CHROME);
      await page.getByRole('button', { name: 'Save changes' }).click();
      await visible(page, /^Saved\./);
      await page.goto(viewById('work').path);
      await hydrated(page);
      await page.getByRole('button', { name: 'New chat in test-chambers' }).click();

      const composer = page.getByRole('textbox', { name: 'First message' });

      await composer.fill('Get the chamber board ready for the release.');
      await composer.press('Enter');
      await page.getByRole('button', { name: 'Start 3 runs' }).click();
      await visible(page, 'All three are working');
      await page
        .getByRole('region', { name: 'Development overview' })
        .getByText(/^3\s*active runs$/)
        .waitFor();
    },
  },
];

const testChambers = async (origin: string) => {
  const response = await fetch(`${origin}/api/dashboard`);

  if (!response.ok) {
    throw new Error(`The demo's dashboard answered ${response.status}.`);
  }

  const { projects } = DashboardSchema.parse(await response.json());

  return projects?.find(({ name }) => name === 'test-chambers')?.path ?? '';
};

const startDemo = async (kind: Exclude<Shot['demo'], 'frame'>): Promise<Demo> => {
  const child = Bun.spawn(
    [
      'bun',
      '--no-env-file',
      'src/dev-demo.ts',
      '--no-open',
      `--now=${DEMO_NOW}`,
      '--port=0',
      '--no-chrome',
      ...(kind === 'fresh' ? ['--fresh'] : []),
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
    let banner: string | undefined;

    const origin = await readLine(child.stdout, (line) => {
      banner ??= demoBannerPattern().exec(line)?.groups?.origin;

      return line === DEMO_IDLE ? banner : undefined;
    });

    return { origin, repository: kind === 'fresh' ? '' : await testChambers(origin), stop };
  } catch (error) {
    await stop();
    throw error;
  }
};

const scrub = (page: Page) =>
  page.evaluate((checkout) => {
    const swaps: [RegExp, string][] = [
      [new RegExp(checkout.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`), 'g'), '~/visor'],
      [/\S*\/visor-demo-\w+\/home/g, '~'],
      [/\S*\/visor-demo-\w+/g, '~'],
    ];

    const swap = (text: string) =>
      swaps.reduce((result, [pattern, replacement]) => result.replace(pattern, replacement), text);

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);

    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeValue) {
        node.nodeValue = swap(node.nodeValue);
      }
    }

    for (const field of document.querySelectorAll('input, textarea')) {
      if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
        field.value = swap(field.value);
      }
    }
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

  if (!shot.realClock) {
    await page.clock.setFixedTime(shot.now ?? DEMO_NOW);
  }

  try {
    await page.goto(shot.path(demo));

    if (shot.demo !== 'frame') {
      await hydrated(page);
    }

    await shot.prepare?.(page, demo);
    await page.waitForFunction(() => !document.querySelector('.startup-mark, .launch-intro'));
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

const takePopup = async (browser: Browser) => {
  const build = Bun.spawn(['bun', 'run', 'build'], {
    cwd: join(APPS, 'browser-extension'),
    stdout: 'ignore',
    stderr: 'inherit',
  });

  if ((await build.exited) !== 0) {
    throw new Error('The extension build failed.');
  }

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

const wanted = [...SHOTS, ...FRAME_SHOTS].filter(({ name }) => only.size === 0 || only.has(name));

await mkdir(join(OUT, 'assets/screenshots'), { recursive: true });

const browser = await chromium.launch({ executablePath: chromeExecutable() });

let frame: FrameShots | undefined;

try {
  if (wanted.some((shot) => shot.demo === 'frame' || shot.usesFrame)) {
    console.log("Starting the frame's server…");
    frame = await startFrameShots(DEMO_NOW);
  }

  for (const kind of ['fresh', 'seeded', 'frame'] as const) {
    const shots = wanted.filter(({ demo }) => demo === kind);

    if (shots.length === 0) {
      continue;
    }

    console.log(`Starting the ${kind} demo…`);

    const demo: Demo =
      kind === 'frame'
        ? { origin: frame?.origin ?? '', repository: '', stop: async () => {} }
        : await startDemo(kind);

    try {
      for (const shot of shots) {
        await take(browser, { ...demo, frame }, shot);
      }
    } finally {
      await demo.stop();
    }
  }

  if (only.size === 0 || only.has('extension-popup')) {
    await takePopup(browser);
  }
} finally {
  await frame?.stop();
  await browser.close();
}
