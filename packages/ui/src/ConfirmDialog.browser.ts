import { expect, test } from '@visor/testing/browser.fixture';

test('draws the stop tone as the danger button and primary as the primary one', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./ConfirmDialog.fixture.tsx', import.meta.url));
  await expect(page.getByRole('alertdialog')).toHaveCount(2);

  // Each confirm button looks like the shared button its tone stands for.
  expect(
    await page.evaluate(() => {
      const look = (element: Element | null | undefined) => {
        if (!element) return 'missing';

        const style = getComputedStyle(element);

        return [style.color, style.backgroundColor, style.borderColor].join(' ');
      };

      const confirm = (label: string) =>
        [...document.querySelectorAll('[role=alertdialog] button')].find(
          (button) => button.textContent === label,
        );

      return (['danger', 'primary'] as const).map(
        (tone) =>
          look(confirm(tone === 'danger' ? 'stop' : tone)) ===
          look(document.querySelector(`main .button-${tone}`)),
      );
    }),
  ).toEqual([true, true]);
});
