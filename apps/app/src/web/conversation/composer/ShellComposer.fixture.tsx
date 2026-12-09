import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ShellCommand } from '@visor/shared/terminal/shell-command';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';

import { ShellCommandEntry } from '../messages/ShellCommandEntry';
import { ComposerForm } from './ComposerForm';

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

setVimMode(new URLSearchParams(location.search).has('vim'));

const Fixture = () => {
  const [content, setContent] = useState('');
  const [mode, setMode] = useState<'shared' | 'private' | null>(null);
  const [commands, setCommands] = useState<ShellCommand[]>([]);
  const [stops, setStops] = useState(0);

  return (
    <>
      <div data-stops={stops} />
      {commands.map((command) => (
        <ShellCommandEntry key={command.requestId} command={command} ticketKey="PROJ-1" />
      ))}
      <ComposerForm
        content={content}
        onChange={setContent}
        shell={{
          mode,
          onModeChange: setMode,
          onRun: (command, shared) => {
            setCommands((current) => [
              ...current,
              {
                command,
                shared,
                requestId: crypto.randomUUID(),
                output: 'fixture-output',
                truncated: false,
                exitCode: 0,
                status: 'done',
                startedAt: Date.now(),
                durationMs: 100,
              },
            ]);
            setContent('');
            setMode(null);
          },
        }}
        onStopShell={() => setStops((count) => count + 1)}
        onSubmit={(event) => event.preventDefault()}
        authenticated
        pending={false}
        sendDisabled={!content}
        commands={[{ name: 'help', description: 'Help fixture', run: () => {} }]}
        mentionSources={{
          instances: [{ name: 'tower', color: 'blue', icon: 'server', url: 'https://tower.test' }],
          models: [],
        }}
      />
    </>
  );
};

const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <ContextMenuProvider>
          <Fixture />
        </ContextMenuProvider>
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
