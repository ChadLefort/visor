import { QueryClient } from '@tanstack/react-query';
import { createRootRoute } from '@tanstack/react-router';

import { useSidebarWidth } from '~/web/preferences/sidebar-widths';
import { openPage } from '~/web/testing/page.fixture';

import { CodeGitPanel } from './CodeGit';

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

const ChatWidth = () => <output aria-label="Chat panel width">{useSidebarWidth('details')}</output>;

const Code = () => (
  <main id="main-content" style={{ display: 'flex', height: '100dvh' }}>
    <section aria-label="File" style={{ flex: 1, minWidth: 0 }}>
      <ChatWidth />
    </section>
    <CodeGitPanel directory="/repo" tab="changes" onTab={() => {}} onOpen={() => {}} />
  </main>
);

await openPage(createRootRoute({ component: Code }), { client });
