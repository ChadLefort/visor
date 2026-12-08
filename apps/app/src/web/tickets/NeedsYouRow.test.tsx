/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import type { NeedsYouItem } from '@visor/shared/needs-you/needs-you';
import { GridList } from 'react-aria-components';

import { NeedsYouCard } from '~/web/home/NeedsYouCard';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { NeedsYouRow } from './NeedsYouRow';

const review: NeedsYouItem = {
  id: 'review:example/studio#4:review',
  kind: 'review',
  state: 'review',
  label: 'studio#4',
  title: 'Tidy the cart',
  action: 'Review PR',
  reason: 'Requested by glados on studio#4',
  target: { kind: 'pull', repository: 'example/studio', number: 4 },
  pulls: ['example/studio#4'],
  instance: { url: 'https://studio.example.test', name: 'Studio', color: '#f5a623' },
};

it("ends a linked instance's row with its badge in the sidebar and on Home, and only there", async () => {
  const own = { ...review, id: 'review:example/here#5:review', instance: undefined };

  await renderWebComponent(
    <>
      <NeedsYouCard
        needs={[{ kind: 'need', id: review.id, need: review }]}
        dashboard={dashboard}
        onDismiss={() => {}}
      />
      <GridList aria-label="Needs you">
        <NeedsYouRow item={review} />
        <NeedsYouRow item={own} />
      </GridList>
    </>,
    { dashboard },
  );

  expect(screen.getAllByRole('img', { name: 'On Studio' })).toHaveLength(2);
  expect(screen.getByRole('row', { name: /Tidy the cart, on Studio/ })).toBeTruthy();
});
