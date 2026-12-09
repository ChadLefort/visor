import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Ticket } from '@visor/shared/chats/ticket';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import { useConversationSeen } from './useConversationSeen';

let focused = false;
let visible = true;

document.hasFocus = () => focused;
Object.defineProperty(document, 'visibilityState', { get: () => (visible ? 'visible' : 'hidden') });

const ticket: Ticket = {
  key: 'chat-owner',
  source: 'local',
  kind: 'chat',
  summary: 'A response',
  description: '',
  conversationId: 'conversation-owner',
  mode: 'manual',
  status: 'waiting',
  stage: 'research',
  stages: [],
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  results: [],
};

type ActiveProps = { completion?: string; hidden: boolean; loading: boolean };

const Active = ({ completion, hidden, loading }: ActiveProps) => {
  const ref = useConversationSeen({
    ticket: {
      ...ticket,
      completion: completion ? { id: completion, at: ticket.updatedAt } : undefined,
    },
  });

  return (
    <section ref={ref}>
      <div
        className={loading ? 'conversation-panel conversation-skeleton' : 'conversation-panel'}
        key={String(loading)}
        style={{ display: hidden ? 'none' : 'block', minHeight: 100 }}
        data-conversation-panel
        data-conversation-skeleton={loading || undefined}
      >
        Conversation
      </div>
    </section>
  );
};

const Fixture = () => {
  const [open, setOpen] = useState(false);
  const [completion, setCompletion] = useState<string>();
  const [hidden, setHidden] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    Object.assign(window, {
      fixture: {
        open: () => setOpen(true),
        close: () => setOpen(false),
        finish: (id: string) => setCompletion(id),
        hide: (value: boolean) => setHidden(value),
        load: (value: boolean) => setLoading(value),
        frame: () => {
          Object.defineProperty(window, 'parent', { value: {} });
        },
        focus: (value: boolean) => {
          focused = value;
          window.dispatchEvent(new Event('focus'));
        },
        visible: (value: boolean) => {
          visible = value;
          document.dispatchEvent(new Event('visibilitychange'));
        },
      },
    });
  }, []);

  return (
    <>
      <p>Fixture ready</p>
      {open && <Active completion={completion} hidden={hidden} loading={loading} />}
    </>
  );
};

const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={new QueryClient()}>
        <Fixture />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
