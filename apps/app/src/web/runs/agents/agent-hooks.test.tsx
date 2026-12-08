/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import { IMAGE_REFS_HEADER, IMAGE_REFS_VALUE } from '@visor/shared/images/attachments';
import { renderComponent } from '@visor/testing/render.fixture';

import { useAgentTranscript } from './agent-hooks';

const TranscriptProbe = () => {
  const { data } = useAgentTranscript('PROJ-1', '42');
  const firstImage = data?.messages[0]?.images?.[0];

  return (
    <output>
      {firstImage && 'url' in firstImage ? firstImage.url : (data?.partial ?? 'loading')}
    </output>
  );
};

test('requests subagent transcripts with the image-refs opt-in header and decodes image references', async () => {
  const seenHeaders: (string | null)[] = [];

  renderComponent(<TranscriptProbe />, {
    handleRequest: (request) => {
      if (new URL(request.url).pathname !== '/api/tickets/PROJ-1/agents/42') return undefined;

      seenHeaders.push(request.headers.get(IMAGE_REFS_HEADER));

      return Response.json({
        agent: {
          id: '42',
          role: 'reviewer',
          assignment: 'Inspect screenshot.',
          status: 'reported',
          statusLabel: 'Result ready',
        },
        messages: [
          {
            id: '5:0',
            role: 'user',
            text: 'See image',
            images: [
              {
                mimeType: 'image/png',
                url: '/api/tickets/PROJ-1/agents/42/images/5/0',
                width: 40,
                height: 20,
              },
            ],
          },
        ],
        partial: '',
        tools: [],
      });
    },
  });

  await waitFor(() =>
    expect(screen.getByRole('status').textContent).toBe('/api/tickets/PROJ-1/agents/42/images/5/0'),
  );
  expect(seenHeaders).toEqual([IMAGE_REFS_VALUE]);
});
