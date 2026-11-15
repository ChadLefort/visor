import type { Page } from '@playwright/test';
import { expect, fakeBackend, type OpenFixture, test } from '@visor/testing/browser.fixture';

// A ticket or a chat opening with its reads held: the skeleton holds every part where it lands, so
// letting the reads through moves nothing.

const ENTRY = new URL('./ConversationLoad.fixture.tsx', import.meta.url);

const PARTS = [
  '.run-header h1',
  '.ticket-links',
  '.lifecycle',
  '.conversation-panel .panel-heading',
  '.timeline-region',
  '.conversation-bottom',
  '.stage-activity',
  '.conversation-progress',
  '.composer-wrap',
  '.evidence-panel',
];

type Boxes = Record<string, number[][]>;

// Where each part and each of its matches sits, rounded to the pixel.
const boxes = (page: Page, parts = PARTS): Promise<Boxes> =>
  page.evaluate(
    (selectors) =>
      Object.fromEntries(
        selectors.map((selector) => [
          selector,
          [...document.querySelectorAll(selector)].flatMap((element) => {
            const { left, top, width, height } = element.getBoundingClientRect();

            return width || height ? [[left, top, width, height].map(Math.round)] : [];
          }),
        ]),
      ),
    parts,
  );

// Within a pixel, as the browser rounds a row that centres its title rather than sitting on it.
const expectSameBoxes = (loading: Boxes, loaded: Boxes, parts = PARTS) => {
  for (const part of parts) {
    expect(loaded[part]?.length, part).toBe(loading[part]?.length);
    loaded[part]?.forEach((box, index) =>
      box.forEach((side, at) =>
        expect(Math.abs(side - (loading[part]?.[index]?.[at] ?? NaN)), part).toBeLessThanOrEqual(1),
      ),
    );
  }
};

type OpenOptions = { search?: string; near?: boolean };

// Opens the item with its reads held; `near` is what this device remembers of the account's limits.
const open = async (page: Page, openFixture: OpenFixture, { search = '', near }: OpenOptions) => {
  if (near !== undefined)
    await page.addInitScript(
      (value) =>
        localStorage.setItem(
          'visor:statusline:usage-warning',
          JSON.stringify({ state: { near: value }, version: 1 }),
        ),
      near,
    );

  // The conversation's own read never answers; the fixture's `release` hands the page its data.
  await fakeBackend(page, (request) =>
    new URL(request.url).pathname.startsWith('/api/tickets/')
      ? new Promise<Response>(() => {})
      : undefined,
  );
  await openFixture(ENTRY, { search });
  await expect(page.locator('[data-conversation-skeleton]')).toBeAttached();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  return boxes(page);
};

const release = async (page: Page) => {
  await page.evaluate('window.release()');
  await expect(page.locator('[data-conversation-skeleton]')).toHaveCount(0);
  await expect(page.locator('.composer .cm-content')).toBeVisible();

  return boxes(page);
};

for (const item of ['ticket', 'chat'] as const)
  test(`a ${item} lands where its skeleton stood, from the header to the composer, on a laptop`, async ({
    page,
    openFixture,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    const loading = await open(page, openFixture, { search: `?item=${item}` });

    // A ticket's banner and its two folded sections, and a chat's link, are there before they load.
    if (item === 'ticket') {
      expect(loading['.stage-activity']).toHaveLength(1);
      expect(loading['.conversation-progress']).toHaveLength(1);
      await expect(page.locator('.conversation-progress > .progress-group')).toHaveCount(2);
    } else expect(loading['.lifecycle']).toHaveLength(0);

    const loaded = await release(page);

    await expect(page.locator('.conversation-progress > .progress-group')).toHaveCount(
      item === 'ticket' ? 2 : 0,
    );
    expectSameBoxes(loading, loaded);
  });

test('a ticket with no checklist or agents keeps its composer and timeline top where they stood', async ({
  page,
  openFixture,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  const loading = await open(page, openFixture, { search: '?item=ticket&bare' });

  // It can't know there are none, so it holds the usual banner and sections.
  expect(loading['.conversation-progress']).toHaveLength(1);

  const loaded = await release(page);

  // The bones held the usual sections' room; without them the transcript takes it, and nothing
  // above it or the composer under it moves.
  expect(loaded['.conversation-progress']).toHaveLength(0);
  expectSameBoxes(loading, loaded, [
    '.run-header h1',
    '.ticket-links',
    '.lifecycle',
    '.conversation-panel .panel-heading',
    '.composer-wrap',
    '.evidence-panel',
  ]);
  expect(loaded['.timeline-region']?.[0]?.[1]).toBe(loading['.timeline-region']?.[0]?.[1]);
});

test("the owner's messages take their side in the skeleton, as Appearance puts them", async ({
  page,
  openFixture,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  const loading = await open(page, openFixture, { search: '?item=chat&sides' });

  // The dashboard carries the choice, so the skeleton waiting on the conversation follows it.
  await page.evaluate('window.releaseDashboard()');

  const skeleton = page.locator('[data-conversation-skeleton] [data-message-sides]');

  await expect(skeleton).toBeAttached();
  expectSameBoxes(loading, await boxes(page));

  const loaded = await release(page);

  await expect(page.locator('[data-timeline-content][data-message-sides]')).toBeAttached();
  expectSameBoxes(loading, loaded);
});

// Coming back, the skeleton draws the run as it showed last time on this device: as many links,
// each as wide, the stage banner and checklist it had or none, and its details' sections, each open
// and as tall as it was, so even a ticket without a checklist lands without a move.
for (const [item, search] of [
  ['ticket', '?item=ticket&bare'],
  ['chat', '?item=chat'],
] as const)
  test(`a ${item} opens on the shape it showed last time, down to its details' sections`, async ({
    page,
    openFixture,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, openFixture, { search });
    await release(page);
    // The run keeps its shape once it goes still.
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('visor:runs:shapes') ?? ''))
      .toContain('"details"');

    const parts = [...PARTS, '.ticket-links > *', '.evidence-panel > *'];

    await open(page, openFixture, { search });
    await expect(page.locator('.evidence-panel details[open]').first()).toBeAttached();

    const loading = await boxes(page, parts);

    await release(page);

    const loaded = await boxes(page, parts);

    expect(loading['.evidence-panel > *']?.length).toBeGreaterThan(1);
    expectSameBoxes(loading, loaded, parts);
  });

test.describe('on a phone', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

  for (const item of ['ticket', 'chat'] as const)
    for (const near of [true, false])
      test(`a ${item} lands where its skeleton stood, with the composer ${near ? 'open for the limit warning it showed last time' : 'resting'}`, async ({
        page,
        openFixture,
      }) => {
        const loading = await open(page, openFixture, {
          search: `?item=${item}${near ? '&near' : ''}`,
          near,
        });

        // Open, the composer's status line shows under its buttons; resting, the composer is one row.
        expect(loading['.composer-wrap']?.[0]?.[3] ?? 0).toBeGreaterThan(near ? 150 : 40);

        const loaded = await release(page);

        expectSameBoxes(loading, loaded);
      });
});
