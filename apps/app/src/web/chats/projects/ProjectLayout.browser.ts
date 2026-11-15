import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser.fixture';

// Stays in a browser: it measures row heights and alignment at phone and desktop widths.

const left = async (page: Page, selector: string) =>
  (await page.locator(selector).first().boundingBox())?.x;

for (const width of [390, 1280]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test(`project headers and compact chat lists fit at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      await openFixture(new URL('./ProjectLayout.fixture.tsx', import.meta.url));

      const rows = page.locator('.project-card-chats .chat-item');

      await expect(rows).toHaveCount(3);

      for (const row of await rows.all())
        expect((await row.boundingBox())?.height).toBeLessThanOrEqual(48);

      const [banner, card] = await Promise.all([
        page.locator('.sidebar .project-row').first().boundingBox(),
        page.locator('.sidebar .chat-item').first().boundingBox(),
      ]);

      expect(banner && card && banner.height >= card.height).toBe(true);

      const [section, project] = await Promise.all([
        left(page, '.projects-heading .ticket-heading-chevron'),
        left(page, '.project-toggle .ticket-heading-chevron'),
      ]);

      expect(Math.abs((section ?? NaN) - (project ?? NaN))).toBeLessThan(1);
      expect(
        Math.abs(
          ((await left(page, '.project-row')) ?? NaN) -
            ((await left(page, '.project-toggle')) ?? NaN),
        ),
      ).toBeLessThan(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    });
  });
}

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("a project's fold toggle sits inside its banner and is easy to tap", async ({
    page,
    openFixture,
  }) => {
    await openFixture(new URL('./ProjectLayout.fixture.tsx', import.meta.url));

    const toggle = page.locator('.sidebar .project-toggle');
    const chats = page.locator('.sidebar .project-chats .chat-item');

    const [row, button, chevron] = await Promise.all(
      [
        '.sidebar .project-row',
        '.sidebar .project-toggle',
        '.sidebar .project-toggle .ticket-heading-chevron',
      ].map((selector) => page.locator(selector).first().boundingBox()),
    );

    if (!row || !button || !chevron) throw new Error('The project banner did not lay out.');

    // The chevron stands clear of the banner's rounded edge, inside its colour.
    expect(chevron.x - row.x).toBeGreaterThanOrEqual(6);
    expect(chevron.y).toBeGreaterThanOrEqual(row.y);
    expect(chevron.y + chevron.height).toBeLessThanOrEqual(row.y + row.height);
    // Its button reaches the banner's edge and is a full touch target around the chevron.
    expect(button.x - row.x).toBeLessThan(1);
    expect(button.height).toBeGreaterThanOrEqual(44);
    expect(button.width).toBeGreaterThanOrEqual(44);
    expect(
      await page.evaluate(
        ([x, y]) => document.elementFromPoint(x, y)?.closest('.project-toggle') !== null,
        [chevron.x + chevron.width / 2, chevron.y + chevron.height / 2] as const,
      ),
    ).toBe(true);

    await expect(chats).toHaveCount(3);
    await toggle.tap();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    // The selected chat stays in sight while its project is folded.
    await expect(chats).toHaveCount(1);
    await toggle.tap();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(chats).toHaveCount(3);
  });
});

// Each card's place and size and Add a project's, to the pixel.
const homeBoxes = (page: Page) =>
  page.evaluate(() =>
    ['.project-card', '.projects-home > :last-child'].flatMap((selector) =>
      [...document.querySelectorAll(selector)].map((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();

        return [left, top, width, height].map(Math.round);
      }),
    ),
  );

for (const [width, isMobile] of [
  [390, true],
  [1280, false],
] as const)
  test.describe(`loading at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, hasTouch: isMobile, isMobile });

    for (const [count, name, bare] of [
      [1, 'one project, the first time,', false],
      [3, 'as many projects as last time', false],
      [0, 'no projects, as last time,', false],
      // A card that says 0 chats is as tall as one whose count opens its chats.
      [2, 'a project without chats', true],
    ] as const)
      test(`${name} lands where its bones were`, async ({ page, openFixture }) => {
        const fixture = new URL('./ProjectLayout.fixture.tsx', import.meta.url);
        const search = `?projects=${count}${bare ? '&bare' : ''}`;

        // The page lists them once, so it knows how many there are.
        if (count !== 1) {
          await openFixture(fixture, { search });
          await expect(page.locator('.projects-home .project-card')).toHaveCount(count);
        }

        await openFixture(fixture, { search: `${search}&held` });
        await expect(page.getByRole('status', { name: 'Loading projects' })).toBeAttached();
        await expect(page.locator('.projects-home .project-card')).toHaveCount(count);
        await expect(page.locator('.projects-home .bone').first()).toBeAttached({
          attached: count > 0,
        });

        const loading = await homeBoxes(page);

        await page.evaluate('window.releaseProjects()');
        await expect(page.locator('.projects-home .bone')).toHaveCount(0);
        expect(await homeBoxes(page)).toEqual(loading);
      });
  });
