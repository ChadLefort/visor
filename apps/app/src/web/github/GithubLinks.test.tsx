/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';

import { ResourceLinks } from '~/web/ci/ResourceLinks';
import { renderWebComponent } from '~/web/testing/render.fixture';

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

  const menu = aria.createTester('Menu', { root: trigger, interactionType: 'keyboard' });

  await menu.open();
  await waitFor(() => expect(menu.getOptions()).toHaveLength(2));
  expect(
    menu.getOptions().map((item) => describeLink(item, item.querySelector('[slot=label]'))),
  ).toEqual(EXPECTED);
});
