import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import { usePickedRunsIn } from './hooks';
import { RunsInChip } from './RunsInChip';
import { useStartQuestion } from './useStartQuestion';

const Fixture = () => {
  const { known, choices, vm, picked, pick } = usePickedRunsIn({
    folder: '/repos/site',
    mode: 'worktree',
  });

  const { asksFirst, question } = useStartQuestion();
  const [started, setStarted] = useState<string>();
  const start = (place: string | null) => setStarted(place ?? 'here');

  return (
    <main>
      <RunsInChip choices={choices} vm={vm} onChange={pick} />
      <button
        type="button"
        disabled={!known}
        onClick={() => {
          if (known && !asksFirst({ runsIn: known, picked, start })) start(vm);
        }}
      >
        Send
      </button>
      {started && <output>Started: {started}</output>}
      {question}
    </main>
  );
};

const element = document.getElementById('root');

if (element) {
  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={new QueryClient()}>
        <Fixture />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
