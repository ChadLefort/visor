// In a real browser: the Save button only shows once CodeMirror's Vim has been typed into.
import { expect, status, test } from './file-editor-page.fixture';

test('the status line has a Save button once there’s something to save', async ({
  page,
  openEditor,
}) => {
  const { saves } = await openEditor();
  const button = status(page).getByRole('button', { name: 'Save', exact: true });

  await expect(button).toHaveCount(0);
  await page.keyboard.type('Ohello');
  await page.keyboard.press('Escape');
  await button.click();
  await expect.poll(() => saves.length).toBe(1);
});
