/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import type { NeedsYouItem } from '@visor/shared/needs-you';
import { GridList } from 'react-aria-components';

import { NeedsYouCard } from '@/web/home/NeedsYouCard';
import { dashboard } from '@/web/local-tasks/test-fixtures';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { NeedsYouRow } from './NeedsYouRow';

const review: NeedsYouItem = {
  id: 'review:example/cake#4:review',
  kind: 'review',
  state: 'review',
  label: 'cake#4',
  title: 'Tidy the cart',
  action: 'Review PR',
  reason: 'Requested by glados on cake#4',
  target: { kind: 'pull', repository: 'example/cake', number: 4 },
  pulls: ['example/cake#4'],
  instance: { url: 'https://cake.example.test', name: 'Cake', color: '#f5a623' },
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

  expect(screen.getAllByRole('img', { name: 'On Cake' })).toHaveLength(2);
  expect(screen.getByRole('row', { name: /Tidy the cart, on Cake/ })).toBeTruthy();
});
