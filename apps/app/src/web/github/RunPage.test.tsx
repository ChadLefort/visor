/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, within } from '@testing-library/react';
import type { GithubJob } from '@visor/shared/github/github';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { RunJobs } from './RunPage';

const JOB_URL = 'https://github.com/example/fixture/actions/runs/7/job/9';

const job: GithubJob = {
  id: 9,
  name: 'Deploy to staging',
  state: 'running',
  url: JOB_URL,
  steps: [{ name: 'Set up job', state: 'passed' }],
};

const headerLinks = () =>
  within(screen.getByRole('region', { name: 'Deploy to staging' }))
    .getAllByRole('link')
    .map((link) => ({
      name: link.getAttribute('aria-label'),
      text: link.textContent?.trim(),
      href: link.getAttribute('href'),
      external: Boolean(link.querySelector('.lucide-external-link')),
    }));

it("a job's header opens its run in Visor, then the job on GitHub, when shown away from the run", async () => {
  await renderWebComponent(<RunJobs repository="example/fixture" jobs={[job]} runId={7} />);

  expect(headerLinks()).toEqual([
    {
      name: 'Open the Actions run in Visor',
      text: 'Actions run',
      href: '/github/example/fixture/actions/runs/7',
      external: false,
    },
    { name: 'Open the job on GitHub', text: 'GitHub', href: JOB_URL, external: true },
  ]);
});

it("on the run's own page a job's header only opens the job on GitHub", async () => {
  await renderWebComponent(<RunJobs repository="example/fixture" jobs={[job]} />);

  expect(headerLinks()).toEqual([
    { name: 'Open the job on GitHub', text: 'GitHub', href: JOB_URL, external: true },
  ]);
});
