import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toasts } from '@visor/ui/toasts/Toasts';
import { createRoot } from 'react-dom/client';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '~/web/settings/assets/settings.css';
import '~/web/shared/assets/setup-controls.css';
import { InstanceSwitcher } from '~/web/instances/InstanceSwitcher';
import { useNotificationPreference } from '~/web/notifications/useNotifications';
import { LinkSettings } from '~/web/settings/instances/LinkSettings';

import { PermissionsSection } from './PermissionsSection';

const tower = 'https://tower.example.test';
const mode = new URL(location.href).searchParams.get('mode');

const members = [
  { name: 'This Mac', url: location.origin },
  { name: 'Tower', url: tower },
  { name: 'Offline Mac', url: 'https://offline.example.test' },
];

const boots = new Map(members.slice(0, 2).map(({ url }) => [url, 'first']));
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

const count = (key: string) => {
  document.body.dataset[key] = String(Number(document.body.dataset[key] ?? 0) + 1);
};

window.visorDesktop = fakeDesktopBridge({
  capabilities: { notifications: true, windowLook: true, frame: true },
  instances: [
    { name: 'This Mac', url: location.origin },
    { name: 'Tower', url: tower },
  ],
  switchInstance: () => {},
  notify: () => true,
  dismissNotification: () => {},
  onNavigate: () => () => {},
  onMenu: () => () => {},
  notificationPermission: async () => {
    count('statusReads');

    return document.body.dataset.permission === 'granted' ? 'granted' : 'denied';
  },
  macPermission: async (action) => {
    if (document.body.dataset.failAction) throw new Error('Could not open System Settings.');

    if (action.action === 'open') document.body.dataset.pane = action.permission;

    count(action.action);
  },
  requestNotificationPermission: async () => {
    count('requested');

    return document.body.dataset.permission === 'granted' ? 'granted' : 'denied';
  },
});

if (mode === 'browser' || mode === 'remote') delete window.visorDesktop.macPermission;

window.fetch = (async (input, init) => {
  const path = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

  if (path === '/api/link') {
    return Response.json({
      linked: true,
      self: location.origin,
      master: tower,
      members,
      sync: { todos: false, calendar: false },
    });
  }

  if (path.startsWith('/api/link/backends')) {
    const target = new URL(path, location.origin).searchParams.get('url');

    return Response.json(
      members
        .filter(({ url }) => !target || target === url)
        .map(({ url }) => ({
          url,
          ...(boots.has(url)
            ? { backend: { bootId: boots.get(url), available: true, restarting: false } }
            : {}),
        })),
    );
  }

  if (path === '/api/link/restart') {
    const { url, bootId } = JSON.parse(typeof init?.body === 'string' ? init.body : '');
    const name = members.find((member) => member.url === url)?.name;

    document.body.dataset.restarted = [document.body.dataset.restarted, name]
      .filter(Boolean)
      .join(',');
    boots.set(url, 'second');

    return Response.json({ bootId, available: true, restarting: true });
  }

  if (path === '/api/setup/permissions') {
    count('checks');

    if (document.body.dataset.failChecks) throw new Error('Could not check permissions.');

    return Response.json([
      { permission: 'app-management' },
      { permission: 'local-network' },
      { permission: 'full-disk', ...(document.body.dataset.disk === 'true' && { granted: true }) },
      { permission: 'accessibility', granted: document.body.dataset.accessibility === 'true' },
      { permission: 'screen-recording', granted: false },
    ]);
  }

  if (path.startsWith('/api/instances/status')) {
    if (path.includes('refresh=true')) count('retried');

    if (document.body.dataset.holdStatus === 'true') {
      await new Promise<void>((resolve) => {
        window.addEventListener('fixture-release-status', () => resolve(), { once: true });
      });
    }

    if (document.body.dataset.failStatus === 'true') throw new Error('Status check unavailable.');

    return Response.json({ [tower]: document.body.dataset.online === 'true' });
  }

  throw new Error(`Unexpected fixture request: ${path}`);
}) as typeof fetch;

const PreferenceObserver = () => {
  const preference = useNotificationPreference();

  return <output aria-label="Notification preference">{String(preference.enabled)}</output>;
};

createRoot(document.getElementById('root')!).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <span>Fixture ready</span>
      <main className="settings-page" style={{ maxWidth: 960, margin: '0 auto' }}>
        <PermissionsSection />
      </main>
      <PreferenceObserver />
      {!mode && (
        <>
          <InstanceSwitcher />
          <LinkSettings />
        </>
      )}
      <Toasts />
    </QueryClientProvider>
  </PreferencesProvider>,
);
