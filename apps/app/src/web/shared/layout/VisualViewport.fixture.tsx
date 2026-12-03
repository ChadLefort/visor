import { QueryClient, QueryClientProvider, useMutationState } from '@tanstack/react-query';
import { Input } from '@visor/ui/controls/controls';
import { createRoot } from 'react-dom/client';

import { SESSION_KEY } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '~/web/dashboard/assets/mobile.css';
import '~/web/conversation/assets/layout.css';
import '~/web/conversation/assets/outline.css';

import { QuestionPrompt } from '~/web/conversation/QuestionPrompt';
import { holdWorkspaceMain } from '~/web/shell/workspace-elements';

import { useVisualViewport } from './useVisualViewport';

const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });

client.setQueryData(SESSION_KEY, { authenticated: true });

const Fixture = () => {
  const answers = useMutationState({ filters: { status: 'success' }, select: () => true });

  useVisualViewport();

  if (new URLSearchParams(location.search).has('page')) {
    return (
      <main style={{ minHeight: 2400 }}>
        <h1>Scrollable page</h1>
        <Input aria-label="Page field" />
      </main>
    );
  }

  return (
    <div className="app-shell" data-app-shell>
      <div className="workspace-main" ref={holdWorkspaceMain}>
        <header className="topbar" data-topbar>
          Conversation
        </header>
        <main className="main-content">
          <div className="active-run">
            <div className="run-workspace">
              <section className="conversation-panel" data-conversation-panel>
                <div className="timeline-region">
                  <div className="timeline">
                    {Array.from({ length: 50 }, (_, index) => (
                      <p key={index} style={{ minHeight: 60 }}>
                        Earlier message {index + 1}
                      </p>
                    ))}
                  </div>
                </div>
                <div className="conversation-bottom">
                  {answers.length ? (
                    <div className="composer" data-composer>
                      <Input aria-label="Reply" />
                    </div>
                  ) : (
                    <QuestionPrompt
                      ticketKey="TEST-1"
                      question={{
                        id: 'viewport-question',
                        question: 'How should I proceed?',
                        options: [{ label: 'Continue' }],
                      }}
                    />
                  )}
                </div>
              </section>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};

const root = document.getElementById('root');

if (!root) throw new Error('Missing fixture root');

createRoot(root).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <Fixture />
    </QueryClientProvider>
  </PreferencesProvider>,
);
