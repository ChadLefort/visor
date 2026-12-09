import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ModelMark } from '@visor/shared/models/model-availability';
import type { ModelOption } from '@visor/shared/models/model-options';
import { Toasts } from '@visor/ui/toasts/Toasts';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { useVimNavigation } from '~/web/vim/useVimNavigation';
import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { ModelPicker } from './ModelPicker';
import { PickerRouter } from './picker-router.fixture';
import { RuntimePicker } from './RuntimePicker';
import '../assets/statusline.css';

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

const models: ModelOption[] = Array.from({ length: 180 }, (_, index) => ({
  provider:
    index % 2 === 0
      ? 'alpha'
      : ([
          'beta',
          'claude-code',
          'github-copilot',
          'openai',
          'provider-with-an-extraordinarily-long-name',
          'zeta',
        ][Math.floor(index / 2) % 6] ?? 'beta'),
  id:
    index === 2
      ? 'model-2-with-a-very-long-unbroken-version-identifier-2026-10-14'
      : `model-${index}`,
  name: `Model ${index === 4 ? 2 : index} with a very long descriptive name${index === 100 ? ' and an extended deployment label that must remain available in its accessible name' : ''}`,
  thinkingLevels: index === 179 ? [] : ['off', 'high'],
  contextWindow: 200_000,
}));

const realisticModels: ModelOption[] = (
  [
    ['anthropic', 'claude-opus-5-5', 'Claude Opus 5.5', 1_000_000],
    ['anthropic', 'claude-sonnet-5-5', 'Claude Sonnet 5.5', 1_000_000],
    ['openai', 'gpt-6-astra', 'GPT-6 Astra', 272_000],
    ['openai', 'gpt-6-luna', 'GPT-6 Luna', 272_000],
    ['openai', 'gpt-6.1-sol', 'GPT-6.1 Sol', 272_000],
    ['claude-code', 'claude-fable-5-1', 'Claude Fable 5.1', 1_000_000],
    ['github-copilot', 'gpt-5.4', 'GPT-5.4', 272_000],
    ['openrouter', 'google/gemini-3.1-pro', 'Gemini 3.1 Pro', 1_000_000],
    ['ollama', 'qwen3.5:9b', 'Qwen 3.5 9B', 128_000],
    ['openai', 'gpt-5.4-mini', 'GPT-5.4 Mini', 272_000],
  ] satisfies [string, string, string, number][]
).map(([provider, id, name, contextWindow]) => ({
  provider,
  id,
  name,
  contextWindow,
  thinkingLevels: ['off', 'high'],
}));

const catalogs = { large: models, small: models.slice(0, 5), realistic: realisticModels };

const REFUSAL = 'Anthropic refused it (subscription)';

const opusRefused: ModelMark = {
  provider: 'anthropic',
  modelId: 'claude-opus-5-5',
  kind: 'refused',
  reason: REFUSAL,
  since: '2026-11-09T08:00:00.000Z',
};

const VimNavigation = () => {
  useVimNavigation();

  return null;
};

if (new URLSearchParams(location.search).has('vim')) setVimMode(true);

export const ModelPickerFixture = () => {
  const [selected, setSelected] = useState<ModelOption | undefined>(models[0]);
  const [defaults, setDefaults] = useState(false);
  const [catalog, setCatalog] = useState<keyof typeof catalogs>('large');
  const [level, setLevel] = useState('unlisted');
  const [refused, setRefused] = useState(false);

  return (
    <PickerRouter>
      <button type="button" onClick={() => setDefaults(!defaults)}>
        Switch context
      </button>
      <button type="button" onClick={() => setCatalog(catalog === 'large' ? 'small' : 'large')}>
        Switch catalog
      </button>
      <button
        type="button"
        onClick={() => {
          setCatalog('realistic');
          setSelected(realisticModels[0]);
        }}
      >
        Realistic catalog
      </button>
      <button
        type="button"
        onClick={() => {
          setCatalog('realistic');
          setSelected(realisticModels[0]);
          setRefused(true);
        }}
      >
        Refused model
      </button>
      <output aria-label="Selected model">{selected?.id ?? 'none'}</output>
      <ModelPicker
        models={catalogs[catalog]}
        selected={selected}
        preferences={{
          favorites:
            catalog === 'realistic'
              ? realisticModels.slice(0, 5).map((model) => `${model.provider}/${model.id}`)
              : ['alpha/model-0'],
        }}
        context={defaults ? 'defaults' : 'conversation'}
        unavailable={refused ? { kind: 'refused', reason: REFUSAL } : undefined}
        marks={refused ? [opusRefused] : undefined}
        isDisabled={false}
        onChange={setSelected}
        onClear={defaults ? () => setSelected(undefined) : undefined}
      />
      <output aria-label="Selected thinking">{level}</output>
      <RuntimePicker
        label="Thinking"
        className="fixture-thinking"
        icon={null}
        value={level}
        displayValue="Custom level"
        options={[
          { id: 'off', label: 'Off', description: 'No thinking' },
          { id: 'disabled', label: 'Unavailable', isDisabled: true },
          { id: 'high', label: 'High', description: 'Think before answering' },
        ]}
        isDisabled={false}
        onChange={setLevel}
      />
    </PickerRouter>
  );
};

const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <VimNavigation />
        <ModelPickerFixture />
        <Toasts />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
