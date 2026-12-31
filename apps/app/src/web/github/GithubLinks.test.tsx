/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { within } from '@testing-library/react';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';

import { useLinkedItems } from '~/web/linked/linked-items';
import { LinkedRows } from '~/web/linked/LinkedRows';
import { renderWebComponent } from '~/web/testing/render.fixture';

const github = {
  kind: 'url' as const,
  target: 'https://github.com/example/fixture/issues/42',
  title: 'GitHub issue',
};

const website = { kind: 'url' as const, target: 'https://example.test/preview', title: 'Preview' };

const noServices = (request: Request) =>
  new URL(request.url).pathname.startsWith('/api/')
    ? Response.json({ error: 'No live services.' }, { status: 404 })
    : undefined;

const Links = () => {
  const { linked } = useLinkedItems({ ...generalTicket, links: [github, website] });

  return linked.map(({ title, items }) => <LinkedRows key={title} items={items} label={title} />);
};

it('marks GitHub links with its brand and opens every link outside Visor', async () => {
  const { container } = await renderWebComponent(<Links />, { handleRequest: noServices });

  const links = within(container)
    .getAllByRole('link')
    .map((link) => ({
      title: link.querySelector('.linked-row-title')?.textContent,
      brand: link.querySelector('svg')?.getAttribute('fill') === 'currentColor',
      target: link.getAttribute('target'),
    }));

  expect(links).toEqual([
    { title: 'GitHub issue', brand: true, target: '_blank' },
    { title: 'Preview', brand: false, target: '_blank' },
  ]);
});
