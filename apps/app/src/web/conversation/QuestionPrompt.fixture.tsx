import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Button } from '@visor/ui/controls/controls';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { SESSION_KEY } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '~/web/dashboard/assets/mobile.css';
import '~/web/dashboard/assets/focus.css';
import './assets/layout.css';
import './assets/outline.css';

import { useVisualViewport } from '~/web/shared/layout/useVisualViewport';
import { holdWorkspaceMain } from '~/web/shell/workspace-elements';

import { QuestionPrompt } from './QuestionPrompt';

const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });

client.setQueryData(SESSION_KEY, { authenticated: true });

const Fixture = () => {
  const [jumped, setJumped] = useState(false);

  useVisualViewport();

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
                <div className="panel-heading" data-panel-heading>
                  A question needs your answer
                </div>
                <div className="timeline-region">
                  <div className="timeline">Earlier conversation</div>
                </div>
                <div className="conversation-bottom">
                  <div className="conversation-navigation">
                    <Button className="latest-button" onPress={() => setJumped(true)}>
                      {jumped ? 'Latest messages' : 'Jump to latest'}
                    </Button>
                  </div>
                  <QuestionPrompt
                    ticketKey="TEST-1"
                    question={{
                      id: 'question',
                      question:
                        'The branch is already checked out in another worktree, and that local branch has diverged from the remote. To avoid disturbing existing work, may I create a fresh worktree from the current pull request head, rebase it onto main, and push with an explicit force-with-lease? Please choose how to proceed, or write your own instructions below.',
                      options: [
                        {
                          label: 'Use a fresh worktree',
                          description: 'Preserve the existing work.',
                        },
                        {
                          label: 'Leave the branch alone',
                          description: 'Do not change any files.',
                        },
                      ],
                    }}
                  >
                    <span>Waiting for your answer</span>
                  </QuestionPrompt>
                </div>
              </section>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <Fixture />
    </QueryClientProvider>
  </PreferencesProvider>,
);
