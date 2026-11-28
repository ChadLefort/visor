import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

import { DEMO_GITHUB_JOBS, demoGh } from '~/demo/integrations';
import { createGithubPanel } from '~/server/github/panel';
import { pageBoxes, settledOn } from '~/web/panels/page-boxes.fixture';

// The demo's failed run loads into the place its skeleton held: the header, both jobs' cards, their
// steps, and the failed step's log, which is a read of its own after the run's.

// The job's log as `gh run view --log` prints it: each line after its job and step.
const jobLog = (id: number) => {
  const job = DEMO_GITHUB_JOBS[id];

  return (job?.steps ?? [])
    .flatMap((step) =>
      step.lines.map((line) => `${job?.name}\t${step.name}\t2026-11-01T12:00:00.0000000Z ${line}`),
    )
    .join('\n');
};

/** The run's and the logs' reads, each waiting on its own hold. */
const runBackend = (run?: Promise<void>, log?: Promise<void>) => {
  const panel = createGithubPanel(demoGh);

  return async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/github/runs/aperture/test-chambers/9001') {
      await run;

      return Response.json(await panel.readRun('aperture/test-chambers', 9001));
    }

    const job = /^\/api\/github\/jobs\/aperture\/test-chambers\/(\d+)\/log$/.exec(pathname)?.[1];

    if (job) {
      await log;

      return Response.json({ text: jobLog(Number(job)), truncated: false });
    }

    return pathname.startsWith('/api/')
      ? Response.json({ error: 'No live services in this fixture.' }, { status: 404 })
      : undefined;
  };
};

const PARTS = [
  '.pull-header',
  '.pull-header h1',
  '.pull-header-meta',
  '.pull-header .page-actions',
  '.job-list',
  '.job-card',
  '.job-card-heading',
  '.step-log > li',
] as const;

const boxes = (page: Page) => pageBoxes(page, PARTS);

for (const width of [1280, 390])
  test(`the run, then its failed step's log, land where the skeleton stood at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const run = Promise.withResolvers<void>();
    const log = Promise.withResolvers<void>();

    await page.setViewportSize({ width, height: 900 });

    try {
      await fakeBackend(page, runBackend(run.promise, log.promise));
      await openFixture(new URL('./RunPage.fixture.tsx', import.meta.url));
      await expect(page.getByRole('status', { name: 'Reading the run' })).toBeAttached();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));

      const loading = await boxes(page);

      // The run lands, and its failed step waits for its log in a box of the log's size.
      run.resolve();
      await expect(page.locator('#run-title')).toBeAttached();
      await expect(page.getByRole('status', { name: 'Reading the log' })).toBeAttached();
      expect(settledOn(await boxes(page), loading)).toEqual(loading);

      log.resolve();
      await expect(page.locator('.job-card .cm-line')).toHaveCount(5);
      await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);
      // Two jobs, three steps and one, as many as the skeleton drew, each where its bone was.
      expect(settledOn(await boxes(page), loading)).toEqual(loading);
    } finally {
      run.resolve();
      log.resolve();
    }
  });

for (const width of [1280, 390])
  test(`a log that lands before its editor holds the log's room, so the jobs under it stay put, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const editor = Promise.withResolvers<void>();

    await page.setViewportSize({ width, height: 900 });

    try {
      // The editor's code waits, as it can on a slow connection, after the run and its log land.
      await page.route('**/LogEditor.tsx*', async (route) => {
        await editor.promise;
        await route.continue();
      });
      await fakeBackend(page, runBackend());
      await openFixture(new URL('./RunPage.fixture.tsx', import.meta.url));
      await expect(page.locator('#run-title')).toBeAttached();
      // The log is here, so it's the editor's stand-in, in the editor's own box.
      await expect(page.locator('.checks-log.log-editor[aria-busy="true"]')).toHaveCount(1);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));

      const waiting = await boxes(page);

      editor.resolve();
      await expect(page.locator('.job-card .cm-line')).toHaveCount(5);
      await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);
      expect(settledOn(await boxes(page), waiting)).toEqual(waiting);
    } finally {
      editor.resolve();
    }
  });
