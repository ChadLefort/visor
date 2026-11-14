import { expect, test, visit } from './demo.fixture';

const STAGES = [
  'Research',
  'Branch',
  'Reproduce',
  'Implement',
  'Validate',
  'Review',
  'Publish',
  'Babysit',
];

test('a finished ticket opens from Development with every stage done', async ({ page }) => {
  await visit(page, '/development');
  await page
    .getByRole('grid', { name: 'Tickets' })
    .getByRole('row', { name: /TEST-429/ })
    .click();

  await expect(page).toHaveURL(/\/development\/TEST-429$/);
  await expect(
    page.getByRole('heading', { name: 'Update the footer year', level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Development lifecycle' }).getByRole('listitem'),
  ).toHaveText(
    // TEST-429 is a copy change, so it skipped Reproduce.
    STAGES.map(
      (stage) => new RegExp(`^${stage}\\s*${stage === 'Reproduce' ? 'Skipped' : 'Completed'}`),
    ),
  );
});

test('a manual ticket waits at each stage until the owner starts it', async ({ page }) => {
  await visit(page, '/development/TEST-436');

  const stages = page.getByRole('region', { name: 'Development lifecycle' }).getByRole('listitem');

  const stage = (name: string) => stages.filter({ hasText: name });

  await expect(stage('Research')).toContainText('Completed');
  await expect(stage('Branch')).toContainText('Needs approval');
  // The ticket carries its stages' names from the workflow, which the activity line says too.
  await expect(page.getByRole('region', { name: 'Stage activity' })).toContainText(
    'Branch is ready to start',
  );

  await page.getByRole('button', { name: 'Start Branch' }).click();

  await expect(stage('Branch')).toContainText('Completed');
  // TEST-436 has nothing to reproduce, so Implement is next.
  await expect(stage('Reproduce')).toContainText('Skipped');
  await expect(stage('Implement')).toContainText('Needs approval');
});
