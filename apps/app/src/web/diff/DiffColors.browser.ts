import { expect, test } from '@visor/testing/browser/browser.fixture';

test('a file shows in its colors in the frame that draws it, on the way down and back', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./DiffColors.fixture.tsx', import.meta.url));

  const preview = page.locator('.diff-preview');

  const lines = () =>
    preview.evaluate((element) => {
      const drawn = [...element.querySelectorAll('*')].flatMap((node) => [
        ...(node.shadowRoot?.querySelectorAll('[data-line]') ?? []),
      ]);

      return {
        drawn: drawn.length,
        plain: drawn.filter((line) => line.querySelectorAll('span[style*="color"]').length < 5)
          .length,
      };
    });

  await expect.poll(async () => (await lines()).drawn).toBeGreaterThan(0);
  await expect.poll(async () => (await lines()).plain).toBe(0);

  const plain = await preview.evaluate(async (element) => {
    const frame = () =>
      new Promise((resolve) => {
        requestAnimationFrame(resolve);
      });

    let uncolored = 0;

    for (const step of [1500, -1500]) {
      for (let frames = 0; frames < 60; frames += 1) {
        if (frames % 4 === 0) element.scrollTop += step;

        await frame();

        for (const node of element.querySelectorAll('*')) {
          for (const line of node.shadowRoot?.querySelectorAll('[data-line]') ?? []) {
            if (line.querySelectorAll('span[style*="color"]').length < 5) uncolored += 1;
          }
        }
      }
    }

    return uncolored;
  });

  expect(plain).toBe(0);
});
