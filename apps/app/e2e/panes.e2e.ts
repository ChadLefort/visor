import { expect, readDashboard, test, visit } from './demo.fixture';

test('the docked terminal follows the focused chat without taking its cursor', async ({ page }) => {
  const { chats = [] } = await readDashboard(page.request);
  const [first, second] = chats.slice(-2);

  if (!first || !second) throw new Error('The demo has fewer than two chats.');

  await page.setViewportSize({ width: 1600, height: 900 });
  await visit(page, `/chat/${first.key}`);
  await page.getByRole('button', { name: 'New pane' }).click();
  await page.getByPlaceholder('What goes in this pane?').fill(second.summary);
  await page.getByRole('option', { name: second.summary }).first().click();
  await expect(page).toHaveURL(new RegExp(`${second.key}$`));

  const opened = (key: string) => page.waitForResponse(`**/api/terminals/${key}/open`);

  const secondShell = opened(second.key);

  await page.keyboard.press('Control+Backquote');
  await secondShell;
  await expect(page.locator('.terminal-panel :focus')).toHaveCount(1);

  const firstShell = opened(first.key);

  const message = page
    .getByRole('group', { name: /pane 1 of 2$/ })
    .locator('.composer .cm-content');

  await message.click();
  await firstShell;
  await page.keyboard.type('for the chat');
  await expect(message).toHaveText('for the chat');
});
