import type { Page } from '@playwright/test';
import type { MemorySettings } from '@visor/shared/agents/memory';
import type { BotOverview } from '@visor/shared/bot/overview';
import type { Cron } from '@visor/shared/crons/crons';
import type { HeartbeatView } from '@visor/shared/crons/heartbeat';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import type { SpeechStatus } from '@visor/shared/speech/speech';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

import { unsetConnector } from '~/web/connectors/connectors-unset.fixture';
import { cronFixture } from '~/web/crons/sidebar-conversations.fixture';

test.use({ timezoneId: 'UTC' });

const LONG_PROMPT =
  'Summarize what changed in test-chambers yesterday and what needs me today. Sections Overnight: alerts and anything on the incident channel. Today: meetings and pull requests waiting on me. Release: what is still open for Test Chambers 4.12.';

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
  status: 'Off',
};

const OVERVIEW: BotOverview = {
  watch: 'Not on watch.',
  canCheck: true,
  day: { start: '2026-11-16T06:00:00.000Z', end: '2026-11-16T22:00:00.000Z', rows: [] },
  did: [],
  next: [],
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
  dictation: { model: 'base.en', installed: [], installing: [], state: 'unavailable' },
  missing,
});

type BotOptions = { crons?: Cron[]; missing?: string[]; soul?: string; instructions?: string };

const saved = (path: string, body: Record<string, unknown>, answers: Record<string, unknown>) => {
  if (path === '/api/memory') return { ...MEMORY, ...body };

  const { settings, revision } = answers[path] as HeartbeatView;

  return { ...HEARTBEAT, settings: { ...settings, ...body }, revision: revision + 1 };
};

const botBackend = (
  held: Promise<void>,
  { crons = CRONS, missing = [], soul = MEMORY.soul, instructions }: BotOptions = {},
) => {
  const home: Dashboard = { ...dashboard, crons, homeAssistant: { connected: true } };

  const answers: Record<string, unknown> = {
    '/api/dashboard': home,
    '/api/bot': OVERVIEW,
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
  };

  return async (request: Request) => {
    const path = new URL(request.url).pathname;

    if (request.method === 'POST' && (path === '/api/memory' || path === '/api/heartbeat')) {
      answers[path] = saved(path, await request.json(), answers);

      return Response.json(answers[path]);
    }

    const switched = home.crons?.find(({ id }) => path === `/api/crons/${id}/enabled`);

    if (switched) {
      const cron = { ...switched, ...(await request.json()) };

      home.crons = home.crons?.map((each) => (each === switched ? cron : each));

      return Response.json(cron);
    }

    const answer = answers[path];

    if (request.method !== 'GET') return undefined;

    await held;

    return answer === undefined ? unsetConnector(request) : Response.json(answer);
  };
};

type Box = [left: number, top: number, width: number, height: number];

const layout = (page: Page, rows: string) =>
  page.evaluate((rowSelector) => {
    const boxes = (selector: string): Box[] =>
      [...document.querySelectorAll(selector)].map((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();

        return [left, top, width, height].map(Math.round) as Box;
      });

    return {
      tabs: boxes('.bot-view > header a'),
      panel: boxes('.bot-panel > :not(:empty)'),
      rows: boxes(rowSelector),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  }, rows);

type TabCase = { tab: string; route: string; rows: string; count: number; options?: BotOptions };

const TABS: TabCase[] = [
  { tab: 'Crons', route: '/bot/crons', rows: '.cron-row', count: 6 },
  { tab: 'Heartbeat', route: '/bot/heartbeat', rows: '.heartbeat-row', count: 4 },
  { tab: 'Persona', route: '/bot/persona', rows: '.markdown-editor', count: 1 },
  { tab: 'Voice', route: '/bot/voice', rows: '.voice-option', count: 3 },
  {
    tab: 'Voice, missing speech',
    route: '/bot/voice',
    rows: '.voice-option',
    count: 3,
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
  await expect(page.locator('[aria-busy="true"], .bone').first()).toBeAttached();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  return release;
};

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

for (const width of [1280, 390]) {
  for (const { tab, route, rows, count, options } of TABS) {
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

        expectSame(loaded.tabs, loading.tabs);
        expect(loading.rows).toHaveLength(count);
        expectSame(loaded.rows, loading.rows);
        expectSame(loaded.panel.slice(0, loading.panel.length), loading.panel);
        expect(loaded.overflow).toBeLessThanOrEqual(0);
      } finally {
        release();
      }
    });
  }
}

for (const [tab, route, text, save] of [
  ['Persona', '/bot/persona', 'Never pads an answer.', 'Save persona'],
  ['Heartbeat', '/bot/heartbeat', 'Stay quiet otherwise.', 'Save'],
] as const) {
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

    await page.keyboard.type('More. ');
    await page.getByRole('button', { name: save, exact: true }).click();
    await expect(page.getByRole('button', { name: save, exact: true })).toBeDisabled();
    await expect(page.locator('.markdown-editor-preview')).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'Write' })).toHaveAttribute('aria-selected', 'true');
  });
}

for (const [tab, route, options] of [
  ['Persona', '/bot/persona', { soul: '' }],
  ['Heartbeat', '/bot/heartbeat', { instructions: '' }],
] as const) {
  test(`${tab} with nothing written yet opens on Write`, async ({ page, openFixture }) => {
    const release = await open(page, openFixture, { route, width: 1280, options });

    release();
    await settled(page);
    await expect(page.getByRole('tab', { name: 'Write' })).toHaveAttribute('aria-selected', 'true');
  });
}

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

for (const width of [1280, 390]) {
  test(`with no crons, the filter bar gives way to the suggestions without moving the heading at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const release = await open(page, openFixture, {
      route: '/bot/crons',
      width,
      options: { crons: [] },
    });

    try {
      const loading = await layout(page, '.cron-row');

      await expect(page.getByText('No crons yet', { exact: false })).toHaveCount(0);
      release();
      await settled(page);
      await expect(page.getByRole('list', { name: 'Suggested crons' })).toBeVisible();

      const loaded = await layout(page, '.cron-row');

      const start = (boxes: Box[]) => boxes.find(([, , boxWidth]) => boxWidth > 0)?.[1];

      expect(loaded.tabs.map((box) => box[1])).toEqual(loading.tabs.map((box) => box[1]));
      expect(start(loaded.panel)).toBe(start(loading.panel));
    } finally {
      release();
    }
  });
}

for (const width of [1280, 390]) {
  test(`Connectors holds its rows in place while each one loads at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const release = await open(page, openFixture, { route: '/bot/connectors', width });

    try {
      const loading = await layout(page, '.connector-row');

      release();
      await settled(page);

      const loaded = await layout(page, '.connector-row');

      expect(loading.rows).toHaveLength(4);
      expectSame(loaded.rows, loading.rows);
      expect(loaded.overflow).toBeLessThanOrEqual(0);
    } finally {
      release();
    }
  });
}

test('a cron switched off in its details keeps them open when the list shows only what is on', async ({
  page,
  openFixture,
}) => {
  const release = await open(page, openFixture, { route: '/bot/crons?show=on', width: 1280 });

  release();
  await settled(page);
  await expect(page.locator('.cron-row')).toHaveCount(4);
  await page.getByRole('button', { name: 'Check chamber 1', exact: true }).click();

  const details = page.getByRole('dialog', { name: 'Agent schedule' });

  await details.getByRole('switch').click({ force: true });
  await expect(page.locator('.cron-row')).toHaveCount(3);
  await expect(details.getByRole('switch')).not.toBeChecked();
});

test('with nothing connected, the Overview says what connecting is for and leads there', async ({
  page,
  openFixture,
}) => {
  const release = await open(page, openFixture, { route: '/bot', width: 1280 });
  const connected = page.getByRole('region', { name: 'Connected' });
  const add = connected.getByRole('link', { name: 'Add a connector' });

  await expect(connected).toBeHidden();
  release();
  await add.click();
  await expect(page.locator('.connector-row').first()).toBeVisible();
});

test('on a phone the Overview lists every Bot page, and each one goes back to it', async ({
  page,
  openFixture,
}) => {
  const release = await open(page, openFixture, { route: '/bot', width: 390 });
  const pages = page.getByRole('navigation', { name: 'Bot pages' });

  await expect(pages.getByRole('link')).toHaveCount(5);
  release();
  await settled(page);

  await expect(pages.getByRole('link')).toHaveText([
    'Crons4 of 6 on',
    'Heartbeat',
    'Persona',
    'Voice',
    'Connectors',
  ]);
  await expect(page.getByRole('navigation', { name: 'Bot sections' })).toBeHidden();
  await pages.getByRole('link', { name: 'Connectors' }).click();
  await page.getByRole('link', { name: 'Back to Bot' }).click();
  await expect(pages).toBeVisible();
});

for (const [tab, route] of [
  ['Persona', '/bot/persona'],
  ['Heartbeat', '/bot/heartbeat'],
] as const) {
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

    await expect(text).toBeFocused();
    await page.keyboard.type(' Again.');
    await expect(text).toContainText('More. Again.');
    await page.keyboard.press('Escape');
    await expect(layer).toHaveCount(0);
    await expect(page.locator('.markdown-editor .cm-content')).toContainText('More. Again.');
  });
}
