import '@visor/ui/assets/styles/base.css';
import '@visor/ui/assets/styles/tokens.css';

import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { useRef } from 'react';
import { createRoot } from 'react-dom/client';

import { usePullRefresh } from './usePullRefresh';

const READS_KEY = ['pull-refresh-reads'];

let reads = 0;

const Fixture = () => {
  const main = useRef<HTMLElement>(null);
  const pull = usePullRefresh(main);

  const list = useQuery({
    queryKey: READS_KEY,
    queryFn: async () => {
      reads += 1;
      await new Promise((resolve) => {
        setTimeout(resolve, 300);
      });

      return reads;
    },
  });

  return (
    <main
      ref={main}
      id="main-content"
      style={{ height: '100dvh', overflowY: 'auto', overscrollBehaviorY: 'none' }}
    >
      {pull}
      <p id="reads">{list.data ?? 0}</p>
      <div id="inner" style={{ height: 120, overflowY: 'auto' }}>
        <div style={{ height: 600 }}>Inner list</div>
      </div>
      <div style={{ height: 2000 }}>Rows</div>
    </main>
  );
};

const element = document.getElementById('root');

if (element) {
  const viewport = document.createElement('meta');

  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  document.head.append(viewport);

  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });

  createRoot(element).render(
    <QueryClientProvider client={client}>
      <Fixture />
    </QueryClientProvider>,
  );
}
