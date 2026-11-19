/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { type AnyRootRoute, createRoute, Outlet } from '@tanstack/react-router';
import { screen, waitFor, within } from '@testing-library/react';

import { PullChecks } from '@/web/github/PullChecks';
import { generalTicket } from '@/web/local-tasks/test-fixtures';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { checksApi, type ChecksApiOptions } from './checks-api.fixture';
import { ChecksButton } from './ChecksDialog';

// Phones, touch, the log editor and how the checks lay out stay in ChecksActions.browser.ts;
// these are the desktop checks' requests, menus and navigation.
type View = 'conversation' | 'pr';

const Checks = ({ view }: { view: View }) =>
  view === 'conversation' ? (
    <ChecksButton
      ticket={{
        ...generalTicket,
        key: 'PROJ-1',
        pullRequest: { number: 42, url: 'https://github.com/example/fixture/pull/42' },
      }}
    />
  ) : (
    <PullChecks
      repository="example/fixture"
      checks={[
        {
          name: 'Unit tests',
          workflow: 'CI',
          state: 'failed',
          runId: 7,
          jobId: 9,
          url: 'https://github.com/example/fixture/actions/runs/7/job/9',
        },
      ]}
    />
  );

const routes = (view: View) => (root: AnyRootRoute) => [
  createRoute({ getParentRoute: () => root, path: '/', component: () => <Checks view={view} /> }),
  createRoute({
    getParentRoute: () => root,
    path: '/github/$owner/$repo/actions/runs/$id',
    component: () => <h1>Actions run details</h1>,
  }),
];

const rerunButton = () => screen.getByRole<HTMLButtonElement>('button', { name: /^Re-run$/ });

const openChecks = async (view: View, options: ChecksApiOptions = {}) => {
  const api = checksApi(options);

  const rendered = await renderWebComponent(<Outlet />, {
    dashboard: null,
    routes: routes(view),
    handleRequest: api.handleRequest,
  });

  if (view === 'conversation')
    await rendered.user.click(await screen.findByRole('button', { name: /Checks$/ }));

  await waitFor(() => expect(document.querySelector('.checks-job-actions')).not.toBeNull());

  if (!api.state.running) await waitFor(() => expect(rerunButton().disabled).toBe(false));

  return { ...rendered, ...api };
};

// Chooses a re-run from the open menu and waits for its confirmation.
const chooseRerun = async (f: Awaited<ReturnType<typeof openChecks>>, mode: string) => {
  const menu = f.aria.createTester('Menu', { root: rerunButton(), interactionType: 'mouse' });

  await menu.open();
  expect(menu.getMenu()?.getAttribute('aria-label')).toBe('Re-run workflow');

  const option = menu.getOptions().find((item) => item.dataset.key === mode);

  if (!option) throw new Error(`The ${mode} re-run is missing.`);

  await f.user.click(option);

  return waitFor(() => {
    const found = document.querySelector<HTMLElement>('.confirm-modal');

    if (!found) throw new Error('The confirmation is not open.');

    return found;
  });
};

const MODES = {
  job: 'Re-run job',
  failed: 'Re-run failed jobs',
  all: 'Re-run all jobs',
} as const;

for (const view of ['conversation', 'pr'] as const) {
  for (const mode of ['job', 'failed', 'all'] as const) {
    it(`${view} checks confirm and refresh a ${mode} re-run`, async () => {
      const f = await openChecks(view);
      const modal = await chooseRerun(f, mode);

      expect(f.writes).toHaveLength(0);
      expect(modal.textContent).toContain('Actions minutes');

      // The title names the job; its button stays short enough for a phone.
      if (mode === 'job') expect(modal.textContent).toContain('Re-run Unit tests?');

      await f.user.click(within(modal).getByRole('button', { name: MODES[mode] }));
      await waitFor(() => expect(f.writes).toHaveLength(1));
      expect(f.writes[0]).toEqual({
        path:
          mode === 'job'
            ? '/api/github/jobs/example/fixture/9/rerun'
            : '/api/github/runs/example/fixture/7/rerun',
        body: mode === 'job' ? '' : JSON.stringify({ mode }),
      });
      await waitFor(() => {
        expect(document.querySelector('.confirm-modal')).toBeNull();
        expect(rerunButton().disabled).toBe(true);
      });

      if (view === 'conversation') {
        expect(f.reads).toContain('/api/tickets/PROJ-1/ci?refresh=1');
        await waitFor(() =>
          expect(f.reads).toContain('/api/tickets/PROJ-1/ci/runs/7/jobs?refresh=1'),
        );
      }
    });
  }

  it(`${view} checks navigate to the same Actions run without starting a re-run`, async () => {
    const f = await openChecks(view);

    const run = screen.getByRole('link', { name: 'Actions run' });

    expect(run.getAttribute('href')).toBe('/github/example/fixture/actions/runs/7');

    // The conversation's dialog also links out to GitHub, in a new tab.
    if (view === 'conversation')
      expect(
        screen
          .getAllByRole('link')
          .filter((link) => link.getAttribute('target') === '_blank')
          .map((link) => link.textContent.trim()),
      ).toEqual(['Pull request', 'GitHub']);

    await f.user.click(run);
    await screen.findByRole('heading', { name: 'Actions run details' });
    expect(f.writes).toHaveLength(0);
  });

  it(`${view} log errors stop loading and can be retried`, async () => {
    const f = await openChecks(view, { failLog: true });

    await screen.findByText('Log temporarily unavailable.');
    expect(document.body.textContent).not.toContain('Reading the log…');
    f.state.failLog = false;
    await f.user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(document.body.textContent).toContain('fixture log output'));
    expect(document.body.textContent).not.toContain('Log temporarily unavailable.');
    expect(document.body.textContent).not.toContain('Showing the end');
  });
}

it('a refused re-run stays in its confirmation and is not automatically retried', async () => {
  const f = await openChecks('pr', { failPost: true });
  const modal = await chooseRerun(f, 'job');

  await f.user.click(within(modal).getByRole('button', { name: 'Re-run job' }));
  await waitFor(() => expect(modal.textContent).toContain('Re-run refused.'));
  expect(f.writes).toHaveLength(1);
});
