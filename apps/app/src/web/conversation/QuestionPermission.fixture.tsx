import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PERMISSION_ALLOW, PERMISSION_DECLINE } from '@visor/shared/agents/agent-access';
import { createRoot } from 'react-dom/client';

import { SESSION_KEY } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { QuestionPrompt } from './QuestionPrompt';

const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });

client.setQueryData(SESSION_KEY, { authenticated: true });

const description = Array.from(
  { length: 12 },
  (_, line) => `Step ${line + 1}: open the Summer curriculum page right after signing in.`,
).join('\n');

createRoot(document.getElementById('root')!).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <div style={{ padding: 16 }}>
        <QuestionPrompt
          ticketKey="TEST-1"
          question={{
            id: 'permission',
            question: 'File this bug in Jira?',
            options: [{ label: PERMISSION_ALLOW }, { label: PERMISSION_DECLINE }],
            command: `jira issue create -pAP -tBug -s"Curriculum page is blank after sign-in" -b"${description}"`,
          }}
        />
      </div>
    </QueryClientProvider>
  </PreferencesProvider>,
);
