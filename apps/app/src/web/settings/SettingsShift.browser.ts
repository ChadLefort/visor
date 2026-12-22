import type { Page } from '@playwright/test';
import type { FrameSettingsView } from '@visor/frame-shared/wire/frame';
import { IMAGE_LOGIN } from '@visor/shared/setup/setup';
import type { ModelLoginStatus } from '@visor/shared/setup/setup';
import { expect, test } from '@visor/testing/browser/browser.fixture';

import { settingsFixture } from './fixtures.test-utils';
import { frameBackend, frameView } from './frame/frame-settings-backend.fixture';
import { REMEMBERED_TABS } from './frame/remembered-tabs';
import { INSTANCE_COUNT_KEYS } from './instances/count-keys';
import {
  expectSectionStill,
  openHeldSection,
  openSettings,
  rememberCounts,
} from './settings-layout.fixture';

const logins = (image: boolean): ModelLoginStatus => ({
  providers: image
    ? [
        {
          id: IMAGE_LOGIN,
          name: 'ChatGPT images',
          signIn: 'Image generation',
          apiKey: false,
          configured: false,
        },
      ]
    : [],
  models: [],
});

const answerLogins = (image: boolean) => (request: Request) => {
  const { pathname } = new URL(request.url);

  if (pathname === '/api/setup/models') return Response.json(logins(image));

  if (pathname === '/api/error-reports') return Response.json({ state: 'off' });

  return undefined;
};

for (const width of [1440, 2576]) {
  test(`the list of sections is whole from the first paint, image generation and all, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const release = await openHeldSection(page, openFixture, 'advanced', answerLogins(true), {
      width,
    });

    const rows = page.locator('.settings-nav-groups li');

    await expect(rows.filter({ hasText: 'Image generation' })).toHaveCount(1);

    const count = await rows.count();

    await expectSectionStill(page, release, ['.settings-nav-groups li']);
    await expect(rows).toHaveCount(count);
  });
}

test('a build without image generation drops it once, and keeps it dropped on the next visit', async ({
  page,
  openFixture,
}) => {
  const release = await openHeldSection(page, openFixture, 'account', answerLogins(false));
  const imageRow = page.locator('.settings-nav-groups li').filter({ hasText: 'Image generation' });

  await expect(imageRow).toHaveCount(1);
  release();
  await expect(imageRow).toHaveCount(0);

  await page.reload();
  await expect(page.locator('.settings-nav-groups')).toBeVisible();
  await expect(imageRow).toHaveCount(0);
});

test("image generation doesn't say it's unavailable while the sign-ins load", async ({
  page,
  openFixture,
}) => {
  const release = await openHeldSection(page, openFixture, 'image-generation', answerLogins(true));

  await expect(page.locator('#settings-page-title')).toHaveText('Image generation');
  await expect(page.getByText('Not available here')).toHaveCount(0);
  release();
  await expect(page.getByRole('group', { name: 'Image generation' })).toBeVisible();
  await expect(page.getByText('Not available here')).toHaveCount(0);
});

test('the stages keep the canvas above their form from the first frame, while its code loads', async ({
  page,
  openFixture,
}) => {
  await page.addInitScript(() => {
    const seen = new Set<string>();

    const record = () => {
      const form = document.querySelector('.stage-pipeline > .stage-form');

      if (form) {
        seen.add(
          document.querySelector('.stage-pipeline > .stage-canvas-frame')
            ? 'below the canvas'
            : 'beside the list',
        );
      }

      Object.assign(window, { stagePlaces: [...seen] });
      requestAnimationFrame(record);
    };

    requestAnimationFrame(record);
  });

  const release = await openHeldSection(page, openFixture, 'stages', () => undefined);

  release();
  await expect(page.locator('.react-flow__node[data-id="research"]')).toBeVisible();
  expect(await page.evaluate(() => 'stagePlaces' in window && window.stagePlaces)).toEqual([
    'below the canvas',
  ]);
});

test("a project's provider lands in its bone's room, so a path wrapping beside it keeps its lines", async ({
  page,
  openFixture,
}) => {
  const { promise: asked, resolve: answer } = Promise.withResolvers<void>();

  const release = await openHeldSection(
    page,
    openFixture,
    'projects',
    async (request) => {
      if (new URL(request.url).pathname !== '/api/repositories/providers') return undefined;

      await asked;

      return Response.json([{ path: '/workspace/pi', provider: { id: 'github', generic: false } }]);
    },
    { width: 390 },
  );

  const badge = page.locator('.repository-list li:not(.cli-row) .badge');

  release();
  await expect(page.locator('.bone')).toHaveCount(1);
  await expect(badge.locator('.bone')).toBeAttached();
  await expectSectionStill(page, answer, ['.repository-list li:not(.cli-row) .repository-name']);
  await expect(badge).toHaveText('github');
});

const SCREENS = [
  '.se-bar',
  '.se-strip',
  '.se-strip .se-group > :last-child',
  '.se-strip .se-tabs > :first-child',
  '.se-center .frame-stage-frame',
];

for (const [width, height, more] of [
  [1440, 900, ['.se-add-panel', '.se-picked']],
  [390, 844, []],
] as const) {
  test(`Edit screens keeps its bar, strip, panels and frame in place while it loads, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const { promise: held, resolve: release } = Promise.withResolvers<void>();
    const backend = frameBackend([]);

    await page.setViewportSize({ width, height });
    await openSettings(page, openFixture, '/settings/frame/screens', async (request) => {
      await held;

      return backend(request);
    });
    await expect(page.locator('.se-page .se-strip[aria-busy="true"]')).toBeVisible();
    await expectSectionStill(page, release, [...SCREENS, ...more]);
    await expect(page.getByRole('grid', { name: 'Tabs, left to right' })).toBeVisible();
  });
}

const twoTabs: FrameSettingsView = {
  ...frameView,
  layout: { ...frameView.layout, tabs: frameView.layout.tabs.slice(0, 2) },
};

const OPENINGS: [string, string, FrameSettingsView][] = [
  ['opened on Photos', '/settings/frame/screens?screen=idle', frameView],
  ['with the two tabs it remembers', '/settings/frame/screens', twoTabs],
];

for (const [name, at, view] of OPENINGS) {
  test(`Edit screens keeps its tabs in place while it loads, ${name}`, async ({
    page,
    openFixture,
  }) => {
    const { promise: held, resolve: release } = Promise.withResolvers<void>();
    const backend = frameBackend([], view);

    await rememberCounts(page, { [REMEMBERED_TABS]: view.layout.tabs.length });
    await page.setViewportSize({ width: 1440, height: 900 });
    await openSettings(page, openFixture, at, async (request) => {
      await held;

      return backend(request);
    });
    await expect(page.locator('.se-page .se-strip[aria-busy="true"]')).toBeVisible();
    await expectSectionStill(page, release, SCREENS);
  });
}

const MODELS = ['anthropic', 'openai', 'github-copilot'].map((provider) => ({
  provider,
  id: `${provider}-model`,
  name: `${provider} model`,
  contextWindow: 200_000,
  thinkingLevels: ['off', 'high'],
}));

const SECTIONS: {
  section: string;
  name?: string;
  answers: Record<string, unknown>;
  loaded: string;
  counts?: Record<string, number>;
  widths?: readonly number[];
}[] = [
  {
    section: 'notifications',
    answers: {
      '/api/push': {
        publicKey: 'fixture-key',
        devices: [
          { id: '0123456789abcdef', kind: 'phone', addedAt: '2026-11-27T12:00:00.000Z' },
          { id: 'fedcba9876543210', kind: 'phone', addedAt: '2026-11-20T12:00:00.000Z' },
        ],
        apns: false,
        relayUrl: 'https://visor-push.example.com',
      },
    },
    counts: { pushDevices: 2 },
    loaded: '2 devices get them.',
  },
  {
    section: 'instances',
    answers: {
      '/api/link': { linked: false },
      '/api/sharing': {
        available: true,
        enabled: false,
        state: 'off',
        name: 'tower',
        hostname: 'visor-tower.local',
        certificate: 'visor',
        phones: 0,
        publishing: 'bonjour',
        macTrust: 'unavailable',
      },
      '/api/sharing/nearby': [
        {
          id: 'aaaaaaaaaaaaaaaa',
          name: 'Annex',
          url: 'https://visor-annex.local:3141',
          ca: 'a'.repeat(64),
          linked: false,
        },
      ],
    },
    loaded: 'Or start a group here',
  },
  {
    section: 'instances',
    name: 'a linked instance sharing on its network',
    answers: {
      '/api/link': {
        linked: true,
        self: 'https://visor-annex.local:3141',
        master: 'https://visor-annex.local:3141',
        members: [
          { name: 'Annex', url: 'https://visor-annex.local:3141' },
          { name: 'Lab', url: 'https://visor-lab.local:3141' },
        ],
        sync: { todos: true, calendar: false },
      },
      '/api/link/backends': [],
      '/api/sharing': {
        available: true,
        enabled: true,
        state: 'advertising',
        name: 'annex',
        hostname: 'visor-annex.local',
        url: 'https://visor-annex.local:3141',
        certificate: 'visor',
        phones: 1,
        publishing: 'bonjour',
        macTrust: 'unavailable',
      },
      '/api/sharing/nearby': [],
    },
    counts: {
      [INSTANCE_COUNT_KEYS.nearby]: 0,
      [INSTANCE_COUNT_KEYS.nearbyFound]: 0,
      [INSTANCE_COUNT_KEYS.linkMembers]: 2,
      [INSTANCE_COUNT_KEYS.sharingShared]: 1,
      [INSTANCE_COUNT_KEYS.sharingPhones]: 1,
    },
    loaded: 'Sync the calendar',
    widths: [1440],
  },
  {
    section: 'browser-extension',
    answers: { '/api/browser-extension/pairings': { pairings: [] } },
    loaded: 'No extensions connected.',
  },
  {
    section: 'devices',
    answers: {
      '/api/devices': {
        devices: [],
        tools: {
          xcode: { path: '/Applications/Xcode.app/Contents/Developer' },
          android: { path: '/Users/chell/Library/Android/sdk' },
          hub: { version: '1.4.0', running: true },
        },
      },
    },
    loaded: 'expo-device-hub 1.4.0, running',
  },
  {
    section: 'jira',
    answers: {
      '/api/jira/connection': {
        connected: true,
        site: 'https://example.atlassian.net',
        account: { name: 'Chell Johnson', email: 'chell@aperture.example' },
      },
      '/api/jira/boards': { boards: [], complete: true, readAt: new Date().toISOString() },
    },
    loaded: 'Chell Johnson',
  },
  {
    section: 'image-generation',
    answers: { '/api/setup/models': logins(true) },
    loaded: 'ChatGPT images',
  },
  {
    section: 'models',
    answers: {
      '/api/model-visibility': { models: MODELS, chosen: {}, source: 'none' },
      '/api/models/available': { models: MODELS, workspace: { path: null, branch: null } },
    },
    loaded: 'Every model, including ones openai adds later.',
    widths: [1440],
  },
  {
    section: 'account',
    answers: {
      '/api/auth/metadata': { passwordConfigured: false, localTrust: 'enabled', authSource: null },
    },
    loaded: 'On for this app',
  },
];

for (const { section, name, answers, loaded, counts, widths = [1440, 390] } of SECTIONS) {
  for (const width of widths) {
    test(`${name ?? section} loads into its bones without a shift at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      if (counts) await rememberCounts(page, counts);

      const release = await openHeldSection(
        page,
        openFixture,
        section,
        (request) => {
          const answer = answers[new URL(request.url).pathname];

          return answer === undefined ? undefined : Response.json(answer);
        },
        { width },
      );

      await expect(page.locator('.settings-page-body .bone').first()).toBeAttached();
      await expectSectionStill(page, release, ['.settings-section', '.field', '.switch']);
      await expect(page.getByText(loaded).first()).toBeVisible();
    });
  }
}

const pageTitle = (page: Page) =>
  page.evaluate(() =>
    ['.settings-page-header', '.settings-page-header h1'].map((selector) => {
      const { left, top, width, height } =
        document.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect();

      return [left, top, width, height].map(Math.round);
    }),
  );

const openWhileSettingsLoad = async (
  page: Page,
  openFixture: Parameters<typeof openSettings>[1],
  section: string,
  width: number,
) => {
  const { promise: held, resolve: release } = Promise.withResolvers<void>();

  await page.setViewportSize({ width, height: 900 });
  await openSettings(page, openFixture, `/settings/${section}`, async (request) => {
    if (new URL(request.url).pathname !== '/api/settings') return new Promise<undefined>(() => {});

    await held;

    return Response.json({ ...settingsFixture, restartRequired: false });
  });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  return { release, title: await pageTitle(page) };
};

for (const width of [1440, 390]) {
  test(`Browser draws itself while Settings loads, its new switch and all, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const { release } = await openWhileSettingsLoad(page, openFixture, 'browser', width);

    await expectSectionStill(page, release, ['.settings-section', '.field', '.switch']);
    await expect(page.getByText('Chrome debugging address (optional)')).toBeVisible();
  });

  for (const section of ['instances', 'account', 'tools']) {
    test(`${section} keeps its title in place while Settings loads at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      const { release, title } = await openWhileSettingsLoad(page, openFixture, section, width);

      release();
      await expect(
        page
          .locator('.settings-section-page .settings-form, .settings-section-page fieldset')
          .first(),
      ).toBeVisible();
      await expect.poll(() => pageTitle(page)).toEqual(title);
    });
  }
}
