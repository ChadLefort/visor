import { expect, it } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ModelOption } from '@visor/shared/models/model-options';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { renderToStaticMarkup } from 'react-dom/server';

import { modelCatalogKey } from '~/web/data/query-keys';

import { settingsFixture } from './fixtures.test-utils';
import { ModelSettings } from './ModelSettings';

const model: ModelOption = {
  provider: 'fixture-provider',
  id: 'reasoning-model',
  name: 'Reasoning model',
  thinkingLevels: ['off', 'high'],
  contextWindow: 200_000,
};

const render = (value: SettingsValues) => {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });

  client.setQueryData(modelCatalogKey('available'), { models: [model] });

  try {
    return renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <ModelSettings value={value} onChange={() => {}} disabled={false} />
      </QueryClientProvider>,
    );
  } finally {
    client.clear();
  }
};

it('keeps listed-model thinking guidance and saved custom IDs', () => {
  const listed = render({
    ...settingsFixture.settings,
    provider: model.provider,
    model: model.id,
    thinkingLevel: 'high',
  });

  expect(listed).toContain('Default model: Reasoning model');
  expect(listed).toContain('Supported by the selected model.');
  expect(listed).toContain('fixture-provider/reasoning-model');
  expect(listed).toContain('<option value="high" selected="">high</option>');
  expect(listed).toContain('<option value="off">off</option>');

  const custom = render({
    ...settingsFixture.settings,
    provider: 'custom-provider',
    model: 'custom-model-with-a-long-id',
    thinkingLevel: 'high',
  });

  expect(custom).toContain('Default model: custom-provider/custom-model-with-a-long-id');
  expect(custom).toContain('value="custom-model-with-a-long-id"');
  expect(custom).toContain('high (saved)');
  expect(custom).toContain('Choose a listed model to see supported levels.');
});
