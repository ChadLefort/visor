import type { Page } from '@playwright/test';
import type { Capabilities } from '@visor/shared/capabilities';
import { offeredByVisor, TOOL_CATALOG } from '@visor/shared/tool-catalog';
import { expect, test } from '@visor/testing/browser.fixture';

import { settingsFixture } from './fixtures.test-utils';
import {
  expectSectionStill,
  openHeldSection,
  openSettings,
  rememberCounts,
} from './settings-layout.fixture';

const tool = (name: string, more: Partial<Capabilities['tools'][number]> = {}) => ({
  name,
  description: `The ${name} tool.`,
  required: false,
  deferred: false,
  tokens: 100,
  ...more,
});

const capabilities: Capabilities = {
  tools: [
    tool('bash'),
    tool('read'),
    tool('screen_open', { deferred: true }),
    tool('screen_click', { deferred: true }),
    tool('stage_report', { required: true }),
  ],
  skills: [
    {
      name: 'pr-babysit',
      description: 'Drive a PR.',
      path: '/s/a',
      manualOnly: false,
      bundled: false,
      tokens: 30,
    },
  ],
  mcpServers: [],
  webKeys: { brave: false, firecrawl: false },
};

// Vim is off on narrow screens.
test.use({ viewport: { width: 1280, height: 1400 } });

// The choices and switches are in CapabilitySettings.test.tsx; Vim finds its targets by layout.
test('Vim h and l step through the tool choices', async ({ page, openFixture }) => {
  const choices = page.locator('[aria-label="Show tools"]');
  const selected = choices.locator('.segment[data-selected] input');

  await openSettings(page, openFixture, '/settings/tools', (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings')
      return Response.json({
        ...settingsFixture,
        restartRequired: false,
        settings: { ...settingsFixture.settings, disabledTools: ['bash', 'screen_open'] },
      });

    if (pathname.endsWith('/capabilities')) return Response.json(capabilities);

    return undefined;
  });
  await expect(page.locator('[aria-label="Tools"] .capability-name')).toHaveText([
    'bash',
    'read',
    'screen_open',
    'screen_click',
    'stage_report',
  ]);
  await page.evaluate('setVimMode(true)');
  await choices.locator('input').first().focus();
  await page.keyboard.press('l');
  await expect(selected).toHaveAccessibleName('On, 3');
  await page.keyboard.press('h');
  await expect(selected).toHaveAccessibleName('All, 5');

  // Space still picks a choice rather than starting a leader key.
  await choices.locator('input[value="Off"]').focus();
  await page.keyboard.press(' ');
  await expect(selected).toHaveAccessibleName('Off, 2');
});

// The on demand tools last, where Visor's own are and where their bones put their tags.
const onDemandLast: Capabilities = {
  ...capabilities,
  tools: capabilities.tools.toSorted((a, b) => Number(a.deferred) - Number(b.deferred)),
};

// On a phone a row's tags wrap under its name by the name's length, which bones can't know, so the
// bench checks that width on the demo's tools.
for (const width of [1440])
  test(`the tools, skills and MCP servers load into their bones without a shift at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    await rememberCounts(page, { tools: 5, 'tools:onDemand': 2, skills: 1, mcpServers: 0 });

    const release = await openHeldSection(
      page,
      openFixture,
      'tools',
      (request) =>
        new URL(request.url).pathname.endsWith('/capabilities')
          ? Response.json(onDemandLast)
          : undefined,
      { width },
    );

    // A bone for each row the lists had, and a line where no MCP servers will say so.
    await expect(page.locator('[aria-label="Reading tools"] .capability-list > li')).toHaveCount(5);
    await expect(page.locator('[aria-label="Reading skills"] .capability-list > li')).toHaveCount(
      1,
    );
    await expect(page.locator('p[aria-label="Reading mcp servers"]')).toHaveCount(1);
    await expect(page.getByText(/^No servers in/)).toHaveCount(0);

    const rows = page.locator('.capability-list > li');

    const bones = await rows.evaluateAll((items) =>
      items.map((item) => item.getBoundingClientRect().top),
    );

    await expectSectionStill(page, release, ['.settings-section', '.settings-panel']);
    await expect(page.getByText(/^No servers in/)).toBeVisible();
    expect(
      await rows.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top)),
    ).toEqual(bones);
  });

// Every tool Visor lists, as many as the owner has, so the counts and rows are as wide as his.
const visorTools: Capabilities = {
  ...capabilities,
  tools: Object.entries(TOOL_CATALOG)
    .filter(([name]) => !offeredByVisor(name))
    .map(([name, info]) =>
      tool(name, {
        description: `The ${name} tool, described at about the length a real one is. More here.`,
        required: 'required' in info && info.required,
        deferred: 'deferred' in info && info.deferred,
      }),
    ),
};

// What a phone shows of the choices and the rows: options a line tall, apart from their counts.
const phoneLayout = (page: Page) =>
  page.evaluate(() => {
    const box = (element: Element | null | undefined) => {
      if (!element) throw new Error('A part is missing.');

      return element.getBoundingClientRect();
    };

    const options = [...document.querySelectorAll('[aria-label="Show tools"] .segment')].map(
      (segment) => {
        const label = document.createRange();
        const count = box(segment.querySelector('.segment-count'));

        label.selectNodeContents(
          [...segment.childNodes].find((node) => node.nodeType === Node.TEXT_NODE) ?? segment,
        );

        return {
          lines: label.getClientRects().length,
          tall: box(segment).height >= 44,
          apart: count.left - label.getBoundingClientRect().right >= 4,
        };
      },
    );

    // The rows whose name, tags, tokens or description reach the switch, or whose description wraps.
    const crowded = [...document.querySelectorAll('[aria-label="Tools"] .capability-switch')]
      .filter((row) => {
        const track = box(row.querySelector('.switch-track'));

        const parts = [...row.querySelectorAll('.settings-switch-label *')].map((part) =>
          box(part),
        );

        const detail = row.querySelector('.settings-switch-label > span');

        return (
          parts.some((part) => part.right > track.left) ||
          box(detail).height >= 2 * parseFloat(getComputedStyle(detail as Element).lineHeight)
        );
      })
      .map((row) => row.querySelector('.capability-name')?.textContent);

    return {
      options,
      crowded,
      sideways: document.documentElement.scrollWidth - innerWidth,
    };
  });

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('the tool choices stay a line tall, slide sideways and leave the rows clear', async ({
    page,
    openFixture,
  }) => {
    await openSettings(page, openFixture, '/settings/tools', (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/settings')
        return Response.json({ ...settingsFixture, restartRequired: false });

      return pathname.endsWith('/capabilities') ? Response.json(visorTools) : undefined;
    });
    await expect(page.locator('[aria-label="Tools"] .capability-name')).toHaveCount(
      visorTools.tools.length,
    );
    await page.evaluate(() => document.fonts.ready);

    const strip = page.locator('[aria-label="Show tools"]');
    const last = strip.locator('.segment').last();

    for (const width of [320, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });

      const layout = await phoneLayout(page);

      expect(layout.options, `${width}px`).toEqual(
        Array.from({ length: 5 }, () => ({ lines: 1, tall: true, apart: true })),
      );
      expect(layout.crowded, `${width}px`).toEqual([]);
      expect(layout.sideways, `${width}px`).toBeLessThanOrEqual(0);
    }

    // Always on is past the edge at 320px; the arrow keys bring it into view as they pick it.
    await page.setViewportSize({ width: 320, height: 844 });
    await expect(last).not.toBeInViewport({ ratio: 1 });
    await strip.locator('input').first().focus();

    for (let step = 0; step < 4; step++) await page.keyboard.press('ArrowRight');

    await expect(last).toHaveAttribute('data-selected', 'true');
    await expect(last).toBeInViewport({ ratio: 1 });
  });
});
