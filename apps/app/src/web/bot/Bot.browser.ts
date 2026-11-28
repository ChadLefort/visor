import type { Page } from '@playwright/test';
import type { Cron } from '@visor/shared/crons';
import type { Dashboard } from '@visor/shared/dashboard';
import type { HeartbeatView } from '@visor/shared/heartbeat';
import type { MemorySettings } from '@visor/shared/memory';
import type { SpeechStatus } from '@visor/shared/speech';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

import { cronFixture } from '~/web/crons/sidebar-conversations.fixture';
import { dashboard } from '~/web/local-tasks/test-fixtures';

// Each Bot tab while its reads are held, then once they land: nothing moves, and the skeleton has
// the rows the content does.
test.use({ timezoneId: 'UTC' });

const LONG_PROMPT =
  'Summarize what changed in test-chambers yesterday and what needs me today. Sections Overnight: alerts and anything on the incident channel. Today: meetings and pull requests waiting on me. Release: what is still open for Test Chambers 4.12.';

// Six crons as an owner keeps them: the first ran and has a longer prompt, the rest a line each.
const CRONS: Cron[] = Array.from({ length: 6 }, (_, index) => ({
  ...cronFixture,
  id: `cron-${index}`,
  name: index ? `Check chamber ${index}` : 'Morning briefing',
  prompt: index
    ? `Check whether the cake for chamber 0${index} has shipped and say so plainly.`
    : LONG_PROMPT,
  schedule: { kind: 'weekly', days: [1, 2, 3, 4, 5], times: ['07:00'] },
  enabled: index < 4,
  runs: index
    ? []
    : [{ at: new Date(Date.now() - 3_600_000).toISOString(), status: 'started', chat: 'chat-1' }],
}));

const MEMORY: MemorySettings = {
  soul: 'Dry, exact and kind.\n\nNever pads an answer.',
  user: 'Lives in Austin.\n\nPrefers short answers.',
  memory: 'The staging deploy runs at noon.\n\nAtlas hosts the media stack.',
  folder: '/visor',
  limits: { soul: 4000, memory: 2200, user: 1375 },
};

const HEARTBEAT: HeartbeatView = {
  settings: {
    enabled: false,
    channel: 'discord',
    fast: false,
    windows: [
      { start: '09:00', end: '11:00' },
      { start: '13:00', end: '21:00' },
    ],
    timeZone: 'UTC',
    everyMinutes: 30,
    quietMinutes: 120,
    sources: ['tickets', 'pulls', 'feedback', 'calendar'],
    instructions: 'Message me about:\n- Blocked tickets\n- Failing checks\n\nStay quiet otherwise.',
  },
  revision: 1,
  beats: [],
};

const speech = (missing: string[]): SpeechStatus => ({
  folder: '/visor/speech',
  hearing: !missing.length,
  speaking: true,
  voice: 'glados',
  voices: [
    {
      id: 'glados',
      name: 'GLaDOS',
      description: "Aperture Science's facility AI: dry, clinical and a little too pleased.",
      sample: 'Hello.',
      installed: false,
    },
  ],
  missing,
});

// Every connector not set up yet.
const CONNECTORS: Record<string, unknown> = {
  '/api/beszel': { tokenSet: false },
  '/api/immich': { keySet: false },
  '/api/discord': { tokenSet: false, allowedUsers: [] },
  '/api/google': { credentialsSet: false },
  '/api/home-assistant': {
    fast: false,
    tokenSet: false,
    voiceKeySet: false,
    voicePe: { enabled: false, idle: 'off', brightness: 66 },
  },
  '/api/homepage': { keySet: false },
  '/api/vault': { secretSet: false, passwordSet: false },
};

type BotOptions = { crons?: Cron[]; missing?: string[]; soul?: string; instructions?: string };

// What a save answers: the persona with the new text, or the heartbeat at its next revision.
const saved = (path: string, body: Record<string, unknown>, answers: Record<string, unknown>) => {
  if (path === '/api/memory') return { ...MEMORY, ...body };

  const { settings, revision } = answers[path] as HeartbeatView;

  return { ...HEARTBEAT, settings: { ...settings, ...body }, revision: revision + 1 };
};

/** Bot's reads, every one answered only once `held` settles, and the persona's and heartbeat's saves. */
const botBackend = (
  held: Promise<void>,
  { crons = CRONS, missing = [], soul = MEMORY.soul, instructions }: BotOptions = {},
) => {
  const answers: Record<string, unknown> = {
    '/api/dashboard': {
      ...dashboard,
      crons,
      homeAssistant: { connected: true },
    } satisfies Dashboard,
    '/api/memory': { ...MEMORY, soul },
    '/api/heartbeat': {
      ...HEARTBEAT,
      settings: {
        ...HEARTBEAT.settings,
        instructions: instructions ?? HEARTBEAT.settings.instructions,
      },
    },
    '/api/speech': speech(missing),
    '/api/models/available': { models: [] },
    ...CONNECTORS,
  };

  return async (request: Request) => {
    const path = new URL(request.url).pathname;

    if (request.method === 'POST' && (path === '/api/memory' || path === '/api/heartbeat')) {
      answers[path] = saved(path, await request.json(), answers);

      return Response.json(answers[path]);
    }

    const answer = answers[path];

    if (answer === undefined || request.method !== 'GET') return undefined;

    await held;

    return Response.json(answer);
  };
};

type Box = [left: number, top: number, width: number, height: number];

// Each part's box, to the pixel, and how many rows the panel lists.
const layout = (page: Page, rows: string) =>
  page.evaluate((rowSelector) => {
    const boxes = (selector: string): Box[] =>
      [...document.querySelectorAll(selector)].map((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();

        return [left, top, width, height].map(Math.round) as Box;
      });

    return {
      facts: boxes('.bot-view > header .bot-facts > li'),
      tabs: boxes('.bot-tabs > a'),
      panel: boxes('.bot-panel > :not(:empty)'),
      rows: boxes(rowSelector),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  }, rows);

type TabCase = { tab: string; route: string; rows: string; count: number; options?: BotOptions };

const TABS: TabCase[] = [
  { tab: 'Crons', route: '/bot', rows: '.cron-card', count: 6 },
  { tab: 'Heartbeat', route: '/bot/heartbeat', rows: '.heartbeat-section', count: 4 },
  { tab: 'Persona', route: '/bot/persona', rows: '.markdown-editor', count: 1 },
  { tab: 'Voice', route: '/bot/voice', rows: '.voice-option', count: 2 },
  {
    tab: 'Voice, missing speech',
    route: '/bot/voice',
    rows: '.voice-option',
    count: 2,
    options: { missing: ['whisper.bin'] },
  },
];

const open = async (
  page: Page,
  openFixture: (entry: URL, options?: { search?: string }) => Promise<void>,
  { route, width, options }: { route: string; width: number; options?: BotOptions },
) => {
  const { promise: held, resolve: release } = Promise.withResolvers<void>();

  await fakeBackend(page, botBackend(held, options));
  await page.setViewportSize({ width, height: 900 });
  await openFixture(new URL('./Bot.fixture.tsx', import.meta.url), {
    search: `?route=${encodeURIComponent(route)}`,
  });
  await expect(page.locator('[role="status"][aria-busy="true"]').first()).toBeAttached();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  return release;
};

// Box by box, to within a pixel, as text a digit wider or a subpixel edge can move a part that much.
const expectSame = (loaded: Box[], loading: Box[]) => {
  expect(loaded).toHaveLength(loading.length);
  loaded.forEach((box, index) =>
    box.forEach((value, side) =>
      expect(Math.abs(value - (loading[index]?.[side] ?? Number.NaN))).toBeLessThanOrEqual(1),
    ),
  );
};

const settled = async (page: Page) => {
  await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
};

for (const width of [1280, 390])
  for (const { tab, route, rows, count, options } of TABS)
    test(`${tab} holds every part in place from its skeleton to its content at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      const release = await open(page, openFixture, { route, width, options });

      try {
        const loading = await layout(page, rows);

        release();
        await settled(page);

        const loaded = await layout(page, rows);

        // The facts, the tab counts and every block of the panel, each where its bone was.
        expectSame(loaded.facts, loading.facts);
        expectSame(loaded.tabs, loading.tabs);
        expect(loading.rows).toHaveLength(count);
        expectSame(loaded.rows, loading.rows);
        expectSame(loaded.panel.slice(0, loading.panel.length), loading.panel);
        expect(loaded.overflow).toBeLessThanOrEqual(0);
      } finally {
        release();
      }
    });

for (const [tab, route, text, save] of [
  ['Persona', '/bot/persona', 'Never pads an answer.', 'Save persona'],
  ['Heartbeat', '/bot/heartbeat', 'Stay quiet otherwise.', 'Save'],
] as const)
  test(`${tab} opens its saved text on Preview, Enter goes to Write, and a save stays there`, async ({
    page,
    openFixture,
  }) => {
    const release = await open(page, openFixture, { route, width: 1280 });

    release();
    await settled(page);

    const preview = page.getByRole('tab', { name: 'Preview' });

    await expect(preview).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.markdown-editor-preview')).toContainText(text);

    await preview.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.markdown-editor .cm-content')).toBeFocused();
    await expect(page.getByRole('tab', { name: 'Write' })).toHaveAttribute('aria-selected', 'true');

    // A save starts the editor over, on Write where the owner was typing.
    await page.keyboard.type('More. ');
    await page.getByRole('button', { name: save, exact: true }).click();
    await expect(page.getByRole('button', { name: save, exact: true })).toBeDisabled();
    await expect(page.locator('.markdown-editor-preview')).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'Write' })).toHaveAttribute('aria-selected', 'true');
  });

for (const [tab, route, options] of [
  ['Persona', '/bot/persona', { soul: '' }],
  ['Heartbeat', '/bot/heartbeat', { instructions: '' }],
] as const)
  test(`${tab} with nothing written yet opens on Write`, async ({ page, openFixture }) => {
    const release = await open(page, openFixture, { route, width: 1280, options });

    release();
    await settled(page);
    await expect(page.getByRole('tab', { name: 'Write' })).toHaveAttribute('aria-selected', 'true');
  });

test('missing speech set-up comes in below the voice cards, so nothing above it moves', async ({
  page,
  openFixture,
}) => {
  const release = await open(page, openFixture, {
    route: '/bot/voice',
    width: 1280,
    options: { missing: ['whisper.bin'] },
  });

  release();
  await settled(page);
  await expect(page.locator('.bot-panel > .bot-card').last()).toContainText(
    'Finish setting up speech',
  );
});

for (const width of [1280, 390])
  test(`with no crons, the filter bar gives way to the suggestions without moving the heading at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const release = await open(page, openFixture, { route: '/bot', width, options: { crons: [] } });

    try {
      const loading = await layout(page, '.cron-card');

      // A skeleton never says there are none while they load.
      await expect(page.getByText('No crons yet', { exact: false })).toHaveCount(0);
      release();
      await settled(page);
      await expect(page.getByRole('list', { name: 'Suggested crons' })).toBeVisible();

      const loaded = await layout(page, '.cron-card');

      // The Crons tab has no count to show, so the tabs after it close up, but none moves down, and
      // the panel starts where it did. On a phone the heading shows again in the filter bar's place.
      const start = (boxes: Box[]) => boxes.find(([, , boxWidth]) => boxWidth > 0)?.[1];

      expect(loaded.tabs.map((box) => box[1])).toEqual(loading.tabs.map((box) => box[1]));
      expect(start(loaded.panel)).toBe(start(loading.panel));
    } finally {
      release();
    }
  });

for (const width of [1280, 390])
  test(`Connectors lists a skeleton for each connector, the first where the first lands, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const release = await open(page, openFixture, { route: '/bot/connectors', width });

    try {
      const loading = await layout(page, '.connector');

      release();
      await settled(page);

      const loaded = await layout(page, '.connector');

      expect(loading.rows).toHaveLength(7);
      expect(loaded.rows).toHaveLength(7);
      expectSame(loaded.facts, loading.facts);
      expectSame(loaded.tabs, loading.tabs);
      // Each skeleton is a connector as a home lab has it set up, so with none set up here, only
      // the first sits exactly where it lands.
      expect(loaded.rows[0]?.slice(0, 3)).toEqual(loading.rows[0]?.slice(0, 3));
      expectSame(loaded.panel.slice(0, 1), loading.panel.slice(0, 1));
    } finally {
      release();
    }
  });

for (const [tab, route] of [
  ['Persona', '/bot/persona'],
  ['Heartbeat', '/bot/heartbeat'],
] as const)
  test(`${tab} saves from focus mode with the save key, and stays there to keep writing`, async ({
    page,
    openFixture,
  }) => {
    const release = await open(page, openFixture, { route, width: 1280 });

    release();
    await settled(page);
    await page.getByRole('button', { name: 'Focus', exact: true }).click();

    const layer = page.locator('.markdown-focus');
    const text = layer.locator('.cm-content');

    await layer.getByRole('tab', { name: 'Write' }).click();
    await text.click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(' More.');
    await page.keyboard.press('ControlOrMeta+s');
    await expect(layer.getByRole('status')).toHaveText('Saved');

    // Still the same box, still focused: typing goes on, and Esc goes back to the page.
    await expect(text).toBeFocused();
    await page.keyboard.type(' Again.');
    await expect(text).toContainText('More. Again.');
    await page.keyboard.press('Escape');
    await expect(layer).toHaveCount(0);
    await expect(page.locator('.markdown-editor .cm-content')).toContainText('More. Again.');
  });
