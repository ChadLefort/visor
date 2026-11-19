/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { createRoute, Outlet } from '@tanstack/react-router';
import { screen, waitFor, within } from '@testing-library/react';

import { ResourceLinks } from '@/web/ci/ResourceLinks';
import { generalTicket } from '@/web/local-tasks/test-fixtures';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { PullChecks } from './PullChecks';

const github = {
  kind: 'url' as const,
  target: 'https://github.com/example/fixture/issues/42',
  title: 'GitHub issue',
};

const website = { kind: 'url' as const, target: 'https://example.test/preview', title: 'Preview' };

const EXPECTED = [
  { label: 'GitHub issue', brand: true, external: 1, target: '_blank' },
  { label: 'Preview', brand: false, external: 1, target: '_blank' },
];

const describeLink = (link: Element, label: Element | null) => ({
  label: label?.textContent?.trim(),
  brand: link.firstElementChild?.getAttribute('fill') === 'currentColor',
  external: [...link.querySelectorAll('svg')].filter((icon) =>
    icon.classList.contains('lucide-external-link'),
  ).length,
  target: link.getAttribute('target'),
});

const noServices = (request: Request) =>
  new URL(request.url).pathname.startsWith('/api/')
    ? Response.json({ error: 'No live services.' }, { status: 404 })
    : undefined;

// How the links fit the page at phone and desktop widths is in GithubLinks.browser.ts.
it('GitHub resource links keep their labels and external indicators, alone and in the menu', async () => {
  const { aria } = await renderWebComponent(
    <main>
      <section aria-label="GitHub">
        <ResourceLinks ticket={{ ...generalTicket, links: [github] }} />
      </section>
      <section aria-label="Website">
        <ResourceLinks ticket={{ ...generalTicket, links: [website] }} />
      </section>
      <section aria-label="Both">
        <ResourceLinks ticket={{ ...generalTicket, links: [github, website] }} />
      </section>
    </main>,
    { handleRequest: noServices },
  );

  const single = ['GitHub', 'Website'].map((name) => {
    const link = within(screen.getByRole('region', { name })).getByRole('link');

    return describeLink(link, link);
  });

  expect(single).toEqual(EXPECTED);

  const trigger = within(screen.getByRole('region', { name: 'Both' })).getByRole('button', {
    name: 'Links',
  });

  // Enter on the focused trigger opens it, as the keyboard does.
  const menu = aria.createTester('Menu', { root: trigger, interactionType: 'keyboard' });

  await menu.open();
  await waitFor(() => expect(menu.getOptions()).toHaveLength(2));
  expect(
    menu.getOptions().map((item) => describeLink(item, item.querySelector('[slot=label]'))),
  ).toEqual(EXPECTED);
});

const run = {
  run: {
    id: 7,
    repository: 'example/fixture',
    title: 'Fixture',
    workflow: 'CI',
    branch: 'change',
    event: 'push',
    state: 'failed',
    url: 'https://github.com/example/fixture/actions/runs/7',
    createdAt: '2026-11-06T12:00:00.000Z',
  },
  jobs: [{ id: 9, name: 'Unit tests', state: 'failed', steps: [] }],
};

const readOnlyRun = (request: Request) => {
  const { pathname } = new URL(request.url);

  if (!pathname.startsWith('/api/')) return undefined;

  if (request.method !== 'GET')
    return Response.json({ error: 'Read-only fixture.' }, { status: 405 });

  if (pathname === '/api/github/runs/example/fixture/7') return Response.json(run);

  if (pathname === '/api/github/jobs/example/fixture/9/log')
    return Response.json({ text: 'fixture log output' });

  return Response.json({ error: 'No live services in this fixture.' }, { status: 404 });
};

it('PR job GitHub link keeps its brand, text and external indicator beside the other actions', async () => {
  await renderWebComponent(<Outlet />, {
    handleRequest: readOnlyRun,
    routes: (root) => [
      createRoute({
        getParentRoute: () => root,
        path: '/',
        component: () => (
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
        ),
      }),
      createRoute({
        getParentRoute: () => root,
        path: '/github/$owner/$repo/actions/runs/$id',
        component: () => null,
      }),
    ],
  });

  const link = await waitFor(() => {
    const found = document.querySelector('.checks-job-actions a[target="_blank"]');

    if (!found) throw new Error('The job GitHub link is missing.');

    return found;
  });

  const actions = link.closest('.checks-job-actions');
  const icons = [...link.querySelectorAll('svg')];

  expect({
    text: link.textContent?.trim(),
    href: link.getAttribute('href'),
    leadingBrand:
      link.firstElementChild === icons[0] && icons[0]?.getAttribute('fill') === 'currentColor',
    trailingExternal:
      link.lastElementChild === icons[1] && icons[1]?.classList.contains('lucide-external-link'),
    decorative:
      icons.length === 2 && icons.every((icon) => icon.getAttribute('aria-hidden') === 'true'),
    others: [...(actions?.querySelectorAll('a, button') ?? [])]
      .filter((action) => action !== link)
      .map((action) => ({
        text: action.textContent?.trim(),
        branded: Boolean(action.querySelector('svg[fill="currentColor"]')),
        icon: action.querySelector('svg')?.getAttribute('class'),
      })),
  }).toEqual({
    text: 'GitHub',
    href: 'https://github.com/example/fixture/actions/runs/7/job/9',
    leadingBrand: true,
    trailingExternal: true,
    decorative: true,
    others: [
      { text: 'Refresh log', branded: false, icon: expect.stringContaining('lucide-refresh-cw') },
      { text: 'Re-run', branded: false, icon: expect.stringContaining('lucide-play') },
      { text: 'Actions run', branded: false, icon: expect.stringContaining('lucide-workflow') },
    ],
  });
});
