import { expect, test } from '@visor/testing/browser/browser.fixture';

// Stays in a browser: it measures where the folded sections sit at phone width and their dividers'
// computed styles.
test.use({ viewport: { width: 390, height: 800 } });

test('on a phone, folded sections sit together on one line with a divider between each', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./ProgressSections.fixture.tsx', import.meta.url));

  const groups = page.locator('.progress-group');

  await expect(groups).toHaveCount(3);

  const layout = await groups.evaluateAll((elements) => {
    const boxes = elements.map((group) => group.getBoundingClientRect());

    return {
      tops: boxes.map((box) => Math.round(box.top)),
      gaps: boxes.slice(1).map((box, index) => Math.round(box.left - (boxes[index]?.right ?? 0))),
      dividers: elements.map((group) => getComputedStyle(group, '::before').content),
    };
  });

  expect(new Set(layout.tops).size).toBe(1);

  for (const gap of layout.gaps) expect(gap).toBeLessThanOrEqual(16);

  expect(layout.dividers).toEqual(['none', '""', '""']);
});
