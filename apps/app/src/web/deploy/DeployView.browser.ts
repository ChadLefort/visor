import type { Page } from '@playwright/test';
import { expect, fakeBackend, type OpenFixture, test } from '@visor/testing/browser.fixture';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true });

const dispatch = {
  tag: 'v2',
  env: 'prod',
  apps: ['api'],
  workflow: 'deploy-service.yml',
  command: 'gh workflow run deploy-service.yml',
};

test("production's confirmation box is a touch-sized row, clear of the dialog's buttons", async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, (request) => {
    const path = new URL(request.url).pathname;

    if (path === '/api/deploy/options')
      return Response.json({
        repo: 'owner/repo',
        tags: ['v2', 'v1'],
        envs: ['prod', 'qa'],
        apps: ['api'],
        production: ['prod'],
        kinds: { api: 'api' },
      });

    if (path === '/api/deploy/runs') return Response.json([]);

    if (path === '/api/deploy/plan')
      return Response.json({ dispatches: [dispatch], production: true, migrations: false });
  });
  await openFixture(new URL('./DeployView.fixture.tsx', import.meta.url));

  await page.getByRole('button', { name: 'prod' }).click();
  await page.getByRole('button', { name: 'api' }).click();
  await page.getByRole('button', { name: 'Deploy', exact: true }).click();

  const dialog = page.getByRole('alertdialog');
  const sure = dialog.locator('.deploy-confirm-check');

  await expect(sure).toBeVisible();

  const [row, buttons] = await Promise.all([
    sure.boundingBox(),
    dialog.getByRole('button', { name: 'Cancel' }).boundingBox(),
  ]);

  expect(row?.height).toBeGreaterThanOrEqual(44);
  expect(row && buttons && buttons.y - (row.y + row.height)).toBeGreaterThanOrEqual(12);
});

const RUN_URL = 'https://github.com/owner/repo/actions/runs';

const recentRuns = [
  { runId: 12, tag: 'v3', apps: ['web', 'api', 'worker', 'admin', 'docs', 'search'] },
  { runId: 11, tag: 'v2', apps: ['web', 'api'] },
  { runId: 10, tag: 'v1', apps: ['api'] },
].map((run) => ({
  ...run,
  env: 'staging',
  workflow: 'deploy-service.yml',
  command: 'gh workflow run deploy-service.yml',
  url: `${RUN_URL}/${run.runId}`,
}));

const runDetail = (id: number) => ({
  run: {
    repository: 'owner/repo',
    id,
    title: 'Deploy staging',
    workflow: 'deploy-service.yml',
    branch: 'main',
    event: 'workflow_dispatch',
    state: 'running',
    url: `${RUN_URL}/${id}`,
    createdAt: '2026-01-01T00:00:00Z',
  },
  jobs: [
    {
      id: id * 10,
      name: 'Deploy to staging',
      state: 'running',
      url: `${RUN_URL}/${id}/job/${id * 10}`,
      steps: [
        { name: 'Set up job', state: 'passed' },
        { name: 'Deploy', state: 'running' },
      ],
    },
  ],
});

const openRecentDeploys = async (page: Page, openFixture: OpenFixture) => {
  await fakeBackend(page, (request) => {
    const path = new URL(request.url).pathname;

    if (path === '/api/deploy/options')
      return Response.json({
        repo: 'owner/repo',
        tags: ['v3', 'v2', 'v1'],
        envs: ['staging'],
        apps: ['web', 'api'],
        production: [],
        kinds: { api: 'api', web: 'client' },
      });

    if (path === '/api/deploy/runs') return Response.json(recentRuns);

    const run = /^\/api\/github\/runs\/owner\/repo\/(\d+)$/.exec(path);

    // The newest run has a job, the next one can't be read, and the oldest has no jobs yet.
    if (run?.[1] === '11')
      return Response.json({ error: 'GitHub didn’t answer.' }, { status: 502 });

    if (run?.[1] === '10') return Response.json({ ...runDetail(10), jobs: [] });

    if (run) return Response.json(runDetail(Number(run[1])));
  });
  await openFixture(new URL('./DeployView.fixture.tsx', import.meta.url));

  const rows = page.locator('.deploy-run');

  await expect(rows).toHaveCount(recentRuns.length);

  return rows;
};

test('a run without jobs to show still opens in Visor from its message', async ({
  page,
  openFixture,
}) => {
  const rows = await openRecentDeploys(page, openFixture);

  for (const [index, id, message] of [
    [1, 11, 'GitHub didn’t answer.'],
    [2, 10, 'No jobs reported yet.'],
  ] as const) {
    const row = rows.nth(index);

    await row.locator('.deploy-run-trigger').click();

    const state = row.locator('.deploy-run-state');

    await expect(state).toContainText(message);
    await expect(
      state.getByRole('link', { name: 'Open the Actions run in Visor' }),
    ).toHaveAttribute('href', `/github/owner/repo/actions/runs/${id}`);
    await expect(row.locator('.job-card')).toHaveCount(0);
  }
});

const sentDispatches = [
  { ...dispatch, env: 'staging', apps: ['web'] },
  { ...dispatch, env: 'staging', apps: ['api'] },
];

// The plan once it has gone out: run 12 is still going, run 13 has finished.
const sendDeploy = async (page: Page, openFixture: OpenFixture) => {
  await fakeBackend(page, (request) => {
    const path = new URL(request.url).pathname;

    if (path === '/api/deploy/options')
      return Response.json({
        repo: 'owner/repo',
        tags: ['v2'],
        envs: ['staging'],
        apps: ['web', 'api'],
        production: ['staging'],
        kinds: { api: 'api', web: 'client' },
      });

    if (path === '/api/deploy/runs') return Response.json([]);

    if (path === '/api/deploy/plan')
      return Response.json({ dispatches: sentDispatches, production: true, migrations: true });

    if (path === '/api/deploy/dispatch')
      return new Response(
        [
          ...sentDispatches.map((sent, index) => ({
            type: 'result',
            index,
            dispatch: sent,
            status: 'dispatched',
            runId: 12 + index,
            url: `${RUN_URL}/${12 + index}`,
          })),
          { type: 'done', dispatched: 2, failed: 0, stopped: false },
        ]
          .map((event) => JSON.stringify(event))
          .join('\n'),
      );

    if (path === '/api/github/runs/owner/repo/12') return Response.json(runDetail(12));

    if (path === '/api/github/runs/owner/repo/13') {
      const done = runDetail(13);

      return Response.json({ ...done, run: { ...done.run, state: 'passed' } });
    }
  });
  await openFixture(new URL('./DeployView.fixture.tsx', import.meta.url));

  await page.getByRole('button', { name: 'staging' }).click();
  await page.getByRole('button', { name: 'web' }).click();
  await page.getByRole('button', { name: 'api' }).click();
  await expect(page.locator('.deploy-warning')).toHaveText([
    'This goes to production.',
    'Database migrations run up first.',
  ]);
  await page.getByRole('button', { name: 'Deploy', exact: true }).click();

  const dialog = page.getByRole('alertdialog');

  await dialog.locator('.deploy-confirm-check').click();
  await dialog.getByRole('button', { name: 'Start 2 workflows' }).click();
  await expect(page.getByText('2 workflows started.')).toBeVisible();

  return page.locator('.deploy-dispatch');
};

test('a sent plan follows each run and opens it like the rest of the app', async ({
  page,
  openFixture,
}) => {
  const rows = await sendDeploy(page, openFixture);

  await expect(page.locator('.deploy-warning')).toHaveText([
    'This went to production.',
    'Database migrations ran up first.',
  ]);
  // Each row's icon is its run's state, as Recent deploys shows it, not just that it started.
  await expect(rows.nth(0).getByRole('img', { name: 'Running' })).toBeVisible();
  await expect(rows.nth(1).getByRole('img', { name: 'Passed' })).toBeVisible();

  for (const [index, id] of [12, 13].entries()) {
    const link = rows.nth(index).getByRole('link', { name: 'Open the Actions run in Visor' });

    await expect(link).toHaveText('Actions run');
    await expect(link).toHaveClass(/\bbutton-quiet\b/);
    await expect(link.locator('svg.lucide-workflow')).toHaveCount(1);
    await expect(link).toHaveAttribute('href', `/github/owner/repo/actions/runs/${id}`);
  }

  const again = page.getByRole('button', { name: 'Plan another deploy' });

  await expect(again).toHaveClass('text-button');
  await expect(again.locator('svg.lucide-plus')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const width of [390, 1280]) {
  test.describe(`recent deploys at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, isMobile: width < 760 });

    test('each row is its header button, with the run links in the expanded card header', async ({
      page,
      openFixture,
    }) => {
      const rows = await openRecentDeploys(page, openFixture);

      // The button fills its row, so the focus ring, hover and divider line up with no gap below.
      const fits = () =>
        rows.evaluateAll((elements) =>
          elements.map((row) => {
            const box = row.getBoundingClientRect();
            const trigger = row.querySelector('.deploy-run-trigger')?.getBoundingClientRect();

            return Boolean(trigger) && Math.abs((trigger?.bottom ?? 0) - box.bottom) <= 1;
          }),
        );

      expect(await fits()).toEqual([true, true, true]);

      const trigger = rows.first().locator('.deploy-run-trigger');

      await trigger.focus();
      await page.keyboard.press('Enter');
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');

      const panel = rows.first().locator('.deploy-run-panel');
      const header = panel.locator('.job-card-heading');
      const visor = panel.getByRole('link', { name: 'Open the Actions run in Visor' });
      const github = panel.getByRole('link', { name: 'Open the job on GitHub' });

      await expect(header.getByRole('link')).toHaveText(['Actions run', 'GitHub']);
      await expect(visor).toHaveAttribute('href', '/github/owner/repo/actions/runs/12');
      await expect(github).toHaveAttribute('href', `${RUN_URL}/12/job/120`);
      // Nothing follows the steps: the card's header holds the run's links.
      await expect(panel.getByRole('link')).toHaveCount(2);
      expect(
        await panel.evaluate((element) => element.lastElementChild?.classList.contains('job-list')),
      ).toBe(true);

      const [name, actions] = await Promise.all([
        header.getByRole('heading').boundingBox(),
        header.locator('.job-card-actions').boundingBox(),
      ]);

      const apart =
        name && actions && (actions.x >= name.x + name.width || actions.y >= name.y + name.height);

      expect(apart).toBe(true);
      // The closed rows below still end at their buttons.
      expect((await fits()).slice(1)).toEqual([true, true]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    });
  });
}
