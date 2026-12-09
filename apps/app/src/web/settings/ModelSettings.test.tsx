import { expect, it, mock } from 'bun:test';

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

const render = (value: SettingsValues = settingsFixture.settings, disabled = false) => {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });

  client.setQueryData(modelCatalogKey('available'), { models: [model] });

  const onChange = mock(() => {});

  try {
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <ModelSettings value={value} onChange={onChange} disabled={disabled} />
      </QueryClientProvider>,
    );

    expect(onChange).not.toHaveBeenCalled();

    return html;
  } finally {
    client.clear();
  }
};

it('groups model and thinking controls together while keeping custom IDs in their disclosure', () => {
  const html = render();

  expect(html).toContain('aria-label="Default model: Use default model"');
  expect(html).toContain('>Thinking</span>');
  expect(html).toContain('Choose a listed model to see supported levels.');
  expect(html).toContain('name="provider"');
  expect(html).toContain('name="model"');
});

it('keeps listed-model thinking guidance and saved custom IDs without changing values on render', () => {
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

it('preserves disabled states for both pickers and custom ID inputs', () => {
  const html = render(settingsFixture.settings, true);

  expect(html).toMatch(/class="settings-model-trigger"[^>]*disabled=""/);
  expect(html).toMatch(/class="field settings-thinking"[^>]*data-disabled="true"/);
  expect((html.match(/<input[^>]*>/g) ?? []).every((input) => /\bdisabled\b/.test(input))).toBe(
    true,
  );
});
