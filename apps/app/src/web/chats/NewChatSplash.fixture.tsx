import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '~/web/chats/assets/chat.css';
import '~/web/chats/assets/project.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';

import { NewChatSplash } from './NewChatSplash';

const icon = new URLSearchParams(location.search).get('icon') === 'code' ? 'code' : 'auto';
const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    <QueryClientProvider client={new QueryClient()}>
      <NewChatSplash
        hello="Evening, Chell"
        project={{
          path: '/Users/chell/development/aperture/chamber-tests',
          name: 'chamber-tests',
          icon,
          iconVersion: 'fixture',
        }}
      />
    </QueryClientProvider>,
  );
}
