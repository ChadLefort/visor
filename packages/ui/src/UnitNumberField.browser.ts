import type { Locator, Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser.fixture';

const field = (page: Page, label: string) =>
  page.locator('.field').filter({ has: page.locator('label').getByText(label, { exact: true }) });

const input = (page: Page, label: string) => field(page, label).getByRole('textbox');

const step = (page: Page, label: string, name: 'Increase' | 'Decrease') =>
  field(page, label).getByRole('button', { name }).click();

const saved = (page: Page) => page.locator('#saved');

// Replaces the value as typing over a selection does, then leaves the field.
const typeOver = async (page: Page, target: Locator, text: string) => {
  await target.selectText();
  await page.keyboard.insertText(text);
  await page.keyboard.press('Tab');
};

const center = async (target: Locator) => {
  const box = await target.boundingBox();

  if (!box) throw new Error('Nothing to press.');

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./UnitNumberField.fixture.tsx', import.meta.url));
  await expect(page.locator('[aria-describedby]').first()).toBeAttached();
});

test('reads its unit after the value and sits in a compact box', async ({ page }) => {
  const limit = input(page, 'Time limit');

  await expect(limit).toHaveAccessibleName('Time limit');
  await expect(limit).toHaveAccessibleDescription('minutes Scripts stop after this long.');
  // Sized to "60", not stretched across the page.
  expect(
    (await field(page, 'Time limit').locator('.unit-number-group').boundingBox())?.width,
  ).toBeLessThan(240);
});

test('types, steps and clamps to its range', async ({ page }) => {
  const limit = input(page, 'Time limit');

  await typeOver(page, limit, '12');
  await expect(saved(page)).toHaveText('12');

  await step(page, 'Time limit', 'Increase');
  await expect(saved(page)).toHaveText('13');
  await step(page, 'Time limit', 'Decrease');
  await expect(saved(page)).toHaveText('12');

  // Above the maximum and below the minimum, the value settles at the bound on blur.
  await typeOver(page, limit, '90');
  await expect(saved(page)).toHaveText('60');
  await expect(limit).toHaveValue('60');
  await expect(field(page, 'Time limit').getByRole('button', { name: 'Increase' })).toBeDisabled();

  await typeOver(page, limit, '0');
  await expect(saved(page)).toHaveText('1');
  // One minute, not one minutes.
  await expect(limit).toHaveAccessibleDescription('minute Scripts stop after this long.');
});

test('a disabled field takes no input and its steppers do nothing', async ({ page }) => {
  const retry = field(page, 'Retry after');

  await expect(input(page, 'Retry after')).toBeDisabled();
  await expect(retry.getByRole('button')).toHaveCount(2);

  for (const button of await retry.getByRole('button').all()) await expect(button).toBeDisabled();

  await expect(retry.locator('.unit-number-group')).toHaveAttribute('data-disabled');
  await expect(input(page, 'Retry after')).toHaveAccessibleName('Retry after');
  await expect(input(page, 'Retry after')).toHaveAccessibleDescription('seconds');
});

test('reads the unit before the description and any error', async ({ page }) => {
  const chats = input(page, 'Keep chats');

  await expect(chats).toHaveAccessibleName('Keep chats');
  await expect(chats).toHaveAccessibleDescription('days 0 keeps them.');

  await typeOver(page, chats, '400');
  await expect(chats).toHaveAccessibleDescription('days 0 keeps them. A year at most.');
});

test('keeps the + stepper still as the unit turns singular and plural', async ({ page }) => {
  const chats = field(page, 'Keep chats');
  const plus = chats.getByRole('button', { name: 'Increase' });

  const position = async () => {
    const box = await plus.boundingBox();

    return [box?.x, box?.width];
  };

  // The value and the unit form showing with it, so each position is taken once its step rendered.
  const settled = async (value: string, unit: string) => {
    await expect(chats.getByRole('textbox')).toHaveValue(value);
    await expect(chats.locator('.unit-number-unit [data-shown="true"]')).toHaveText(unit);
  };

  // The fonts load after the first layout and change the width of the text beside the stepper.
  await page.evaluate(() => document.fonts.ready.then(() => document.fonts.status));
  await settled('0', 'days');

  const at = [await position()];

  for (const [value, unit] of [
    ['1', 'day'],
    ['2', 'days'],
  ] as const) {
    await step(page, 'Keep chats', 'Increase');
    await settled(value, unit);
    at.push(await position());
  }

  expect(at[0]?.[0]).toBeDefined();
  expect(at[1]).toEqual(at[0]);
  expect(at[2]).toEqual(at[0]);
});

test('a press on the unit or the box around the value puts the caret in it', async ({ page }) => {
  const limit = field(page, 'Time limit');
  const value = input(page, 'Time limit');

  const unit = await center(limit.locator('.unit-number-unit'));

  await page.mouse.click(unit.x, unit.y);
  await expect(value).toBeFocused();

  await value.blur();
  await expect(value).not.toBeFocused();

  // The strip under the value, in the box's bottom padding.
  const [inputBox, groupBox] = await Promise.all([
    value.boundingBox(),
    limit.locator('.unit-number-group').boundingBox(),
  ]);

  if (!inputBox || !groupBox) throw new Error('The field has no box.');

  await page.mouse.click(inputBox.x + 2, groupBox.y + groupBox.height - 2);
  await expect(value).toBeFocused();

  // The steppers still step, and stay out of the tab order.
  const increase = await center(limit.getByRole('button', { name: 'Increase' }));

  await page.mouse.click(increase.x, increase.y);
  await expect(saved(page)).toHaveText('6');
  expect(
    await limit
      .getByRole('button')
      .evaluateAll((buttons) =>
        buttons.every((button) => button instanceof HTMLElement && button.tabIndex === -1),
      ),
  ).toBe(true);
});
