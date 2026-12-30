import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { markSent } from '@visor/editor/comments/snippets';
import type { AgentComment, ResolvedComment } from '@visor/shared/chats/ticket';
import type { CodeComment } from '@visor/shared/code/comments';
import type { DiffScope } from '@visor/shared/git/diff-scopes';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY, snapshotKey } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { MacHostContext } from '@visor/ui/responsive/mac-host';

import { recordingPhone } from '~/web/phone-host/phone-host.fixture';

import '~/web/shared/review/assets/review.css';
import { DiffViewer } from './DiffViewer';
import { phoneDiff } from './phone-diff';

const ticket = {
  key: 'DEMO-1',
  summary: 'Fix the thing',
  status: 'waiting',
  workspace: '/repo',
  repository: '/repo',
};

const client = new QueryClient();

client.setQueryData(snapshotKey('DEMO-1'), { ticket, messages: [] });

const agentComments: AgentComment[] = [
  { id: 'shown', path: 'src/app.ts', line: 2, endLine: 2, text: 'On a line it shows', at: '' },
  { id: 'hidden', path: 'src/app.ts', line: 90, endLine: 90, text: 'Past the change', at: '' },
];

const resolvedComments: ResolvedComment[] = [{ id: 'sent', reason: 'changed it', at: '' }];

client.setQueryData(DASHBOARD_KEY, {
  tickets: [{ ...ticket, agentComments, resolvedComments }],
  chats: [],
});

const sentComment = (id: string, line: number, oldSide?: DiffScope): CodeComment => ({
  id,
  path: 'src/app.ts',
  line,
  text: 'const c = 4;',
  note: `Note on ${id}`,
  ...(oldSide ? { oldSide } : {}),
});

markSent(
  '/repo',
  [
    sentComment('sent', 3),
    sentComment('old-elsewhere', 2, 'branch'),
    sentComment('old-here', 2, 'working'),
  ],
  { key: 'DEMO-1', summary: 'Fix the thing' },
);

const mac = new URLSearchParams(location.search).has('mac');
const { told: toPhone, win, host } = recordingPhone();

const hosted = mac ? { phone: phoneDiff(client, 'DEMO-1', { inlineComments: true, host }) } : {};

hosted.phone?.serve();
Object.assign(window, { toPhone, visorPhone: win.visorPhone });

const element = document.createElement('main');

document.body.append(element);
createRoot(element).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <MacHostContext value={mac}>
        <ContextMenuProvider>
          <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
            <DiffViewer ticketKey="DEMO-1" file="src/app.ts" {...hosted} />
          </div>
        </ContextMenuProvider>
      </MacHostContext>
    </QueryClientProvider>
  </PreferencesProvider>,
);
