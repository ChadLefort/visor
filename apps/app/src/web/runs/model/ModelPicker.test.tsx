import { expect, it } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ModelOption } from '@visor/shared/types';
import { Dialog } from 'react-aria-components';
import { renderToStaticMarkup } from 'react-dom/server';

import { favoriteKey, filterModels } from './model-picker';
import { ModelPicker } from './ModelPicker';
import { ModelPickerContent } from './ModelPickerContent';
import { PickerRouter } from './picker-router.fixture';

const models: ModelOption[] = [
  {
    provider: 'z-provider',
    id: 'reasoning-v2',
    name: 'Reasoning',
    thinkingLevels: ['high'],
    contextWindow: 200000,
  },
  {
    provider: 'a-provider',
    id: 'fast-v1',
    name: 'Fast',
    thinkingLevels: ['off'],
    contextWindow: 100000,
  },
  {
    provider: 'a-provider',
    id: 'reasoning-v1',
    name: 'Reasoning',
    thinkingLevels: ['off', 'high'],
    contextWindow: 100000,
  },
];

it('searches only supplied Visor-filtered models by name, exact ID fragments and provider with favorites first', () => {
  expect(filterModels(models, ['z-provider/reasoning-v2'], '').map(favoriteKey)).toEqual([
    'z-provider/reasoning-v2',
    'a-provider/fast-v1',
    'a-provider/reasoning-v1',
  ]);
  expect(filterModels(models, [], 'REASONING a-provider').map(favoriteKey)).toEqual([
    'a-provider/reasoning-v1',
  ]);
  expect(filterModels(models, [], 'v2').map(favoriteKey)).toEqual(['z-provider/reasoning-v2']);
  expect(filterModels(models, [], 'missing')).toEqual([]);
  expect(
    filterModels(models, ['z-provider/reasoning-v2'], '', { favoritesOnly: true }).map(favoriteKey),
  ).toEqual(['z-provider/reasoning-v2']);
  expect(
    filterModels(models, ['z-provider/reasoning-v2'], '', {
      provider: 'a-provider',
      favoritesOnly: true,
    }),
  ).toEqual([]);
  expect(
    filterModels(models, [], 'reasoning', { provider: 'a-provider' }).map(favoriteKey),
  ).toEqual(['a-provider/reasoning-v1']);
  expect(filterModels([], ['z-provider/reasoning-v2'], '')).toEqual([]);
  expect(models[0]?.provider).toBe('z-provider');
});

const selected = models[0];

if (!selected) throw new Error('Missing model fixture');

const render = (preferences = true, available = models) =>
  renderToStaticMarkup(
    <PickerRouter>
      <Dialog>
        <ModelPickerContent
          alertIds={{ title: 'alert-title', reason: 'alert-reason' }}
          models={available}
          selected={selected}
          preferences={preferences ? { favorites: ['z-provider/reasoning-v2'] } : undefined}
          onSelect={() => {
            throw new Error('Rendering or searching must not select a model');
          }}
          onFavoriteChange={() => {
            throw new Error('Rendering must not change a favorite');
          }}
        />
      </Dialog>
    </PickerRouter>,
  );

it('uses a searchable dialog and grid rows with their own favorite toggle', () => {
  const html = render();

  expect(html).toContain('Search models');
  expect(html).toContain('role="grid"');
  expect(html).toContain('role="row"');
  expect(html).toContain('3 of 3 models');
  expect(html).toContain('href="/settings/models?setting=models.picker"');
  expect(html).toContain('Remove Reasoning (z-provider) from favorites');
  expect(html).toContain('aria-pressed="true"');
  expect(html).toContain('Current model');
  expect(html).toContain('Filter by provider');
  expect(html).toContain('aria-label="Favorites"');
  expect(html.indexOf('z-provider · reasoning-v2')).toBeLessThan(html.indexOf('fast-v1'));
});

it('shows an absent current model separately without synthesizing a selectable row', () => {
  const html = renderToStaticMarkup(
    <PickerRouter>
      <Dialog>
        <ModelPickerContent
          alertIds={{ title: 'alert-title', reason: 'alert-reason' }}
          models={[]}
          selected={{ provider: 'custom', id: 'not-listed', name: 'Custom' }}
          context="defaults"
          onSelect={() => {
            throw new Error('No inferred selection');
          }}
          onFavoriteChange={() => {
            throw new Error('No inferred favorite');
          }}
          onClear={() => {}}
        />
      </Dialog>
    </PickerRouter>,
  );

  expect(html).toContain('custom/not-listed · Not listed');
  expect(html).toContain('Use default model');
  expect(html).not.toContain('class="model-row"');
  expect(html).toContain('aria-label="Known models"');
});

it('turns the stars off without favorites to show', () => {
  const legacy = render(false);

  expect(legacy.match(/class="model-favorite"[^>]*disabled=""/g)).toHaveLength(3);
  expect(render(true, [])).toContain('No models are listed by the current Visor filter');
});

it('keeps the model in use in its list, tagged hidden, when the owner left it out', () => {
  const [kept, ...offered] = models;

  if (!kept) throw new Error('Missing model fixture');

  const html = renderToStaticMarkup(
    <PickerRouter>
      <Dialog>
        <ModelPickerContent
          alertIds={{ title: 'alert-title', reason: 'alert-reason' }}
          models={offered}
          hidden={[kept]}
          selected={kept}
          preferences={{ favorites: [] }}
          onSelect={() => {}}
          onFavoriteChange={() => {}}
        />
      </Dialog>
    </PickerRouter>,
  );

  expect(html).toContain('>hidden</span>');
  expect(html).toContain('Current model · Hidden from the picker');
  expect(html).toContain('3 of 3 models');
  expect(html).not.toContain('Not listed');
});

it('reads as the default model with nothing selected, unless told what to ask for', () => {
  const trigger = (placeholder?: string) =>
    renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <ModelPicker
          models={models}
          placeholder={placeholder}
          isDisabled={false}
          onChange={() => {}}
        />
      </QueryClientProvider>,
    );

  expect(trigger()).toContain('<span>Use default model</span>');
  expect(trigger('Choose a model')).toContain('<span>Choose a model</span>');
});

it('marks a refused model, a favorite here, Unavailable in the list and on the trigger, with why', () => {
  const marks = [
    {
      provider: 'z-provider',
      modelId: 'reasoning-v2',
      kind: 'refused' as const,
      reason: 'z-provider refused it (subscription)',
      since: '2026-11-09T08:00:00.000Z',
    },
  ];

  // The alert offers to try a refused model again, which goes through the query client.
  const list = renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <PickerRouter>
        <Dialog>
          <ModelPickerContent
            alertIds={{ title: 'alert-title', reason: 'alert-reason' }}
            models={models}
            selected={selected}
            unavailable={{ kind: 'refused', reason: marks[0]?.reason ?? '' }}
            marks={marks}
            preferences={{ favorites: ['z-provider/reasoning-v2'] }}
            onSelect={() => {}}
            onFavoriteChange={() => {}}
          />
        </Dialog>
      </PickerRouter>
    </QueryClientProvider>,
  );

  expect(list).toContain('>Reasoning is unavailable</strong>');
  expect(list).toContain('>z-provider refused it (subscription).</p>');
  expect(list).toContain('Try it again');
  expect(list.match(/>Unavailable</g)).toHaveLength(1);
  expect(list).toContain('Current model · Unavailable: z-provider refused it (subscription)');

  const trigger = renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <ModelPicker
        models={models}
        selected={selected}
        unavailable={{ kind: 'refused', reason: 'z-provider refused it (subscription)' }}
        isDisabled={false}
        onChange={() => {}}
      />
    </QueryClientProvider>,
  );

  expect(trigger).toContain(
    'aria-label="Model (applies to next request): Reasoning, unavailable: z-provider refused it (subscription)"',
  );
  expect(trigger).toContain('data-unavailable="true"');
});
