import { expect, test } from '@visor/testing/browser/browser.fixture';

test.use({ viewport: { width: 1440, height: 900 } });

// What crowds the rail: a badge overlapping anything of another stage or cut off by its own box, and
// the rail scrolling sideways.
const railProblems = () => {
  const box = (element: Element) => element.getBoundingClientRect();

  const overlaps = (a: DOMRect, b: DOMRect) =>
    a.left < b.right - 0.5 &&
    b.left < a.right - 0.5 &&
    a.top < b.bottom - 0.5 &&
    b.top < a.bottom - 0.5;

  const rail = document.querySelector('.lifecycle-desktop');
  const stages = [...document.querySelectorAll('.lifecycle-desktop .stage')];

  const label = (stage: Element) => stage.querySelector('.stage-label')?.textContent;

  const scrolls =
    rail && rail.scrollWidth > rail.clientWidth
      ? [`the rail scrolls: ${rail.scrollWidth}px in ${rail.clientWidth}px`]
      : [];

  const badges = stages.flatMap((stage, index) => {
    const badge = stage.querySelector<HTMLElement>('.stage-state');

    if (!badge) return [];

    const name = `${label(stage)} badge`;
    const text = document.createRange();

    text.selectNodeContents(badge);

    const clipped =
      badge.scrollWidth > badge.clientWidth || text.getBoundingClientRect().right > box(badge).right
        ? [`${name} clips "${badge.textContent}"`]
        : [];

    const crowded = stages
      .filter((_, other) => other !== index)
      .flatMap((other) =>
        [...other.querySelectorAll('.stage-marker, .stage-label, .stage-state')]
          .filter((part) => overlaps(box(badge), box(part)))
          .map((part) => `${name} overlaps ${label(other)}'s ${part.className}`),
      );

    return [...clipped, ...crowded];
  });

  return [...scrolls, ...badges];
};

// The navigation sidebar from its default width to its widest, then one leaving the rail just past
// the 900px where it turns into the phone disclosure, the least room it ever has.
const NARROWEST = 499;

type RailCase = { at: string; status?: string; sidebar: number; badges: string[] };

const cases: RailCase[] = [
  ...[320, 400, 480, NARROWEST].map((sidebar) => ({
    at: 'implement',
    sidebar,
    badges: ['Skipped', 'Needs approval'],
  })),
  { at: 'babysit', sidebar: 320, badges: ['Skipped', 'Skipped', 'Needs approval'] },
  { at: 'babysit', sidebar: NARROWEST, badges: ['Skipped', 'Skipped', 'Needs approval'] },
  {
    at: 'babysit',
    status: 'waiting',
    sidebar: NARROWEST,
    badges: ['Skipped', 'Skipped', 'Waiting for you'],
  },
];

for (const { at, status = 'approval', sidebar, badges } of cases) {
  test(`${status} badges at ${at} fit the rail beside a ${sidebar}px sidebar`, async ({
    page,
    openFixture,
  }) => {
    await openFixture(new URL('./Lifecycle.fixture.tsx', import.meta.url), {
      search: `?at=${at}&status=${status}&sidebar=${sidebar}`,
    });

    const rail = page.locator('.lifecycle-desktop');

    await expect(rail).toBeVisible();
    await expect(rail.locator('.stage-state')).toHaveText(badges);
    expect(await page.evaluate(railProblems)).toEqual([]);
  });
}
