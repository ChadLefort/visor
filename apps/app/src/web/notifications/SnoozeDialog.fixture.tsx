import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import { ContextMenuProvider, useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { Button } from 'react-aria-components';

import { snoozeMenuItem, useSnoozeConversations } from './snooze';
import { SnoozeDialog } from './SnoozeDialog';

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(viewport);

const Fixture = () => {
  const openMenu = useContextMenu();
  const snooze = useSnoozeConversations();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        className="button"
        data-context-menu
        onContextMenu={(event) =>
          openMenu?.(event, [
            [
              snoozeMenuItem(
                { key: 'chat-fixture' },
                (request) => snooze.mutate([request]),
                () => setOpen(true),
              ),
              { id: 'nested', label: 'More', items: [{ id: 'child', label: 'Nested action' }] },
            ],
          ])
        }
      >
        Conversation
      </Button>
      <SnoozeDialog conversationKeys={['chat-fixture']} isOpen={open} onOpenChange={setOpen} />
    </>
  );
};

const client = new QueryClient({
  defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
});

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
