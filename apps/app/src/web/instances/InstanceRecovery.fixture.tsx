import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@visor/ui/assets/styles/motion.css';

import { resumeInstance } from './frame';
import { InstanceFrame } from './InstanceFrame';

const params = new URL(location.href).searchParams;
const remote = params.get('remote')!;
const peer = 'https://mac-m1.example.test';
const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(viewport);

window.visorDesktop = fakeDesktopBridge({
  instances: [
    { name: 'Home', url: location.origin },
    { name: 'Remote Mac', url: remote },
    ...(params.has('others') ? [{ name: 'Mac M1', url: peer }] : []),
  ],
});
window.fetch = (async () =>
  Response.json({
    [remote]: false,
    ...(params.has('others') ? { [peer]: params.has('reachable') } : {}),
  })) as unknown as typeof fetch;

const schedule = window.setTimeout.bind(window);

window.setTimeout = ((callback: TimerHandler, delay?: number) =>
  schedule(
    callback,
    delay === 12_000 && !params.has('loading') ? 30 : delay,
  )) as typeof window.setTimeout;

createRoot(document.getElementById('root')!).render(
  <PreferencesProvider>
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <p>Home instance</p>
      <InstanceFrame />
    </QueryClientProvider>
  </PreferencesProvider>,
);
resumeInstance(remote, '/chat/remote-chat');
