import { expect, it } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';

import { ArtifactCard, artifactFromCall, ArtifactsProvider } from './ArtifactsContext';

it('reads the saved artifact from a create_artifact reply', () => {
  expect(
    artifactFromCall(
      'Saved artifact "Review summary" (id review-summary, version 3). The owner can open it from the conversation.',
    ),
  ).toEqual({ title: 'Review summary', id: 'review-summary', version: 3 });
  expect(
    artifactFromCall(
      JSON.stringify([
        {
          type: 'text',
          text: 'Saved artifact "Vim · modes" (id vim-modes, version 1). The owner can open it.',
        },
      ]),
    ),
  ).toEqual({ title: 'Vim · modes', id: 'vim-modes', version: 1 });
  expect(artifactFromCall('Keep an artifact under 1 MB.')).toBeUndefined();
});

it('shows a card with the kind from the conversation and its version', () => {
  const html = renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <ArtifactsProvider
        ticketKey="PROJ-1"
        artifacts={[
          {
            id: 'flow',
            title: 'Checkout flow',
            kind: 'mermaid',
            versions: [2, 1],
            updatedAt: '2026-10-21T00:00:00.000Z',
            bytes: 120,
          },
        ]}
      >
        <ArtifactCard id="flow" title="Checkout flow" version={2} />
      </ArtifactsProvider>
    </QueryClientProvider>,
  );

  expect(html).toContain('Checkout flow');
  expect(html).toContain('Diagram · version 2');
  expect(html).not.toContain('disabled');
});

it('keeps a deleted artifact as a card that says so and does not open', () => {
  const html = renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <ArtifactsProvider ticketKey="PROJ-1" artifacts={[]}>
        <ArtifactCard id="flow" title="Checkout flow" version={2} />
      </ArtifactsProvider>
    </QueryClientProvider>,
  );

  expect(html).toContain('Deleted');
  expect(html).not.toContain('version 2');
  expect(html).toContain('disabled');
});
