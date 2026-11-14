import { expect, test } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ModelCatalog } from '@visor/shared/conversation';
import { renderToStaticMarkup } from 'react-dom/server';

import { activitySnapshot } from '@/web/conversation/activity-data.fixture';
import { DASHBOARD_KEY, modelCatalogKey } from '@/web/data/query-keys';
import { dashboard } from '@/web/local-tasks/test-fixtures';

import { RunStatusline } from './RunStatusline';

const snapshot = activitySnapshot('waiting', '2026-11-09T08:00:00.000Z');

const catalog: ModelCatalog = {
  models: [snapshot.agent.model],
  runnable: ['fixture/fixture'],
  availability: 'available',
  workspace: { path: null, branch: null },
};

const render = (
  marks: NonNullable<typeof dashboard.modelAvailability>['marks'],
  models = catalog,
) => {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });

  client.setQueryData(DASHBOARD_KEY, { ...dashboard, modelAvailability: { marks, fallbacks: [] } });
  client.setQueryData(modelCatalogKey(snapshot.ticket.key), models);

  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <RunStatusline ticket={snapshot.ticket} agent={snapshot.agent} />
    </QueryClientProvider>,
  );
};

test("the model chip says when the chat's model was refused, and why, with no banner", () => {
  const html = render([
    {
      provider: 'fixture',
      modelId: 'fixture',
      kind: 'refused',
      reason: 'OpenAI refused it (subscription)',
      since: '2026-11-09T08:00:00.000Z',
    },
  ]);

  expect(html).toContain(
    'Model (applies to next request): Fixture, unavailable: OpenAI refused it (subscription)',
  );
  expect(html).toContain('data-unavailable="true"');
  expect(html).not.toContain('model-unavailable"');
});

test("a model that's left the catalog is unavailable, one the picker only filters out isn't, and one that runs says nothing", () => {
  expect(render([], { ...catalog, models: [], runnable: [] })).toContain(
    'Fixture, unavailable: fixture isn&#x27;t signed in here, or no longer offers it',
  );
  // Left out of the picker's list, like an unlisted openai-codex model, but it still sends.
  expect(render([], { ...catalog, models: [] })).not.toContain('data-unavailable');
  expect(render([])).not.toContain('data-unavailable');
});

test('only a refusal counts from the marks; a stale missing mark never beats the catalog', () => {
  expect(
    render([
      {
        provider: 'fixture',
        modelId: 'fixture',
        kind: 'missing',
        reason: "fixture isn't signed in here, or no longer offers it",
        since: '2026-11-09T08:00:00.000Z',
      },
    ]),
  ).not.toContain('data-unavailable');
});
