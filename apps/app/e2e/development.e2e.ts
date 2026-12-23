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

test('a finished ticket opens from Work with every stage done', async ({ page }) => {
  await visit(page, '/work');
  await page
    .getByRole('complementary', { name: 'Development navigation' })
    .getByRole('row', { name: /TEST-429/ })
    .first()
    .click();

  await expect(page).toHaveURL(/\/work\/TEST-429$/);
  await expect(
    page.getByRole('heading', { name: 'Show how many chambers are ready', level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Development lifecycle' }).getByRole('listitem'),
  ).toHaveText(
    STAGES.map(
      (stage) => new RegExp(`^${stage}\\s*${stage === 'Reproduce' ? 'Skipped' : 'Completed'}`),
    ),
  );
});

test('a run link saved before Development and Projects became Work still opens the ticket', async ({
  page,
}) => {
  for (const saved of ['/development/TEST-429', '/projects/TEST-429']) {
    await visit(page, saved);
    await expect(page).toHaveURL(/\/work\/TEST-429$/);
  }
});

test('a manual ticket waits at each stage until the owner starts it', async ({ page }) => {
  await visit(page, '/work/TEST-436');

  const stages = page.getByRole('region', { name: 'Development lifecycle' }).getByRole('listitem');

  const stage = (name: string) => stages.filter({ hasText: name });

  await expect(stage('Research')).toContainText('Completed');
  await expect(stage('Branch')).toContainText('Needs approval');
  await expect(page.getByRole('region', { name: 'Stage activity' })).toContainText(
    'Branch is ready to start',
  );

  await page.getByRole('button', { name: 'Start Branch' }).click();

  await expect(stage('Branch')).toContainText('Completed');
  await expect(stage('Reproduce')).toContainText('Skipped');
  await expect(stage('Implement')).toContainText('Needs approval');
});
