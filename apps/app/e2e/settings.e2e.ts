import { expect, readSettings, reload, test, updateSettings, visit } from './demo.fixture';

test('Settings saves the default mode for new tasks the moment it is picked', async ({
  page,
  request,
}) => {
  await visit(page, '/settings');
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    // Its name carries the default mode after it, and Workflow stages starts the same way.
    .getByRole('link', { name: /^Workflow(?! stages)/ })
    .click();

  await expect(page).toHaveURL(/\/settings\/workflow$/);

  const mode = page.getByRole('radiogroup', { name: 'Default mode for new tasks' });

  await expect(mode.getByRole('radio', { name: 'Manual' })).toBeChecked();

  try {
    await mode.getByText('Auto', { exact: true }).click();
    await expect(mode.getByRole('radio', { name: 'Auto' })).toBeChecked();
    await expect
      .poll(async () => (await readSettings(request)).settings.workflowDefaultMode)
      .toBe('auto');
    await expect(page.getByRole('region', { name: 'Save settings' })).toHaveCount(0);

    await reload(page);
    await expect(mode.getByRole('radio', { name: 'Auto' })).toBeChecked();
  } finally {
    // Through the API, whatever state the page was left in.
    await updateSettings(request, { workflowDefaultMode: 'manual' });
  }

  expect((await readSettings(request)).settings.workflowDefaultMode).toBe('manual');
});
