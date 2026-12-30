/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { PushSettingsView } from '@visor/shared/notifications/push';
import { restoreAfterTest } from '@visor/testing/render.fixture';
import { Toasts } from '@visor/ui/toasts/Toasts';

import { useNotificationPreference } from '~/web/notifications/useNotifications';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { settingsFixture } from './fixtures.test-utils';
import { NotificationSettings } from './NotificationSettings';

const PHONE = {
  id: '0123456789abcdef',
  kind: 'phone',
  addedAt: '2026-11-27T12:00:00.000Z',
} as const;

const view = (
  apns: boolean,
  apnsRelay = true,
  forward?: string,
  devices: PushSettingsView['devices'] = [PHONE],
): PushSettingsView => ({
  publicKey: 'vapid',
  devices,
  apns,
  ...(apnsRelay ? { relayUrl: 'https://visor-push.example.com' } : {}),
  ...(forward ? { forward } : {}),
});

const renderNotifications = async (
  initial: { apns: boolean; apnsRelay?: boolean; forward?: string; fail?: boolean } = {
    apns: false,
    apnsRelay: true,
  },
) => {
  const toggles: boolean[] = [];
  const removed: string[] = [];
  let enabled = initial.apns;

  const page = await renderWebComponent(
    <>
      <NotificationSettings value={settingsFixture.settings} onChange={() => {}} disabled={false} />
      <Toasts />
    </>,
    {
      handleRequest: async (request) => {
        const { pathname } = new URL(request.url);

        if (pathname === '/api/push') {
          return Response.json(view(enabled, initial.apnsRelay ?? true, initial.forward));
        }

        if (pathname === '/api/push/apns/enabled') {
          if (initial.fail) return Response.json({ error: 'Relay failed.' }, { status: 500 });

          const body = (await request.json()) as { enabled: boolean };

          toggles.push(body.enabled);
          enabled = body.enabled;

          return Response.json(view(enabled, initial.apnsRelay ?? true, initial.forward));
        }

        if (pathname === '/api/push/devices/remove') {
          removed.push(((await request.json()) as { id: string }).id);

          return Response.json(view(enabled, true, undefined, []));
        }

        return undefined;
      },
    },
  );

  await screen.findByText(initial.forward ? /forwards its notifications/ : /1 device gets them/);

  return { ...page, toggles, removed };
};

it('renders System alerts above iPhone notifications and toggles the push relay', async () => {
  const page = await renderNotifications({ apns: false, apnsRelay: true });
  const switches = screen.getAllByRole('switch');
  const system = screen.getByRole('switch', { name: /System alerts/ });
  const toggle = screen.getByRole<HTMLInputElement>('switch', { name: /iPhone notifications/ });

  expect(switches.indexOf(system)).toBeLessThan(switches.indexOf(toggle));
  expect(toggle.disabled).toBe(false);
  expect(toggle.checked).toBe(false);

  await page.user.click(toggle);

  await waitFor(() => expect(toggle.checked).toBe(true));
  expect(page.toggles).toEqual([true]);

  await page.user.click(toggle);

  await waitFor(() => expect(toggle.checked).toBe(false));
  expect(page.toggles).toEqual([true, false]);
});

it('disables the iPhone toggle when no push relay is configured or notifications are forwarded', async () => {
  const withoutRelay = await renderNotifications({ apns: false, apnsRelay: false });

  const unavailable = screen.getByRole<HTMLInputElement>('switch', {
    name: /iPhone notifications/,
  });

  expect(unavailable.disabled).toBe(true);
  withoutRelay.unmount();

  await renderNotifications({
    apns: false,
    apnsRelay: true,
    forward: 'https://lead.example.com',
  });

  const forwarded = screen.getByRole<HTMLInputElement>('switch', {
    name: /iPhone notifications/,
  });

  expect(forwarded.disabled).toBe(true);
});

it('keeps the iPhone toggle off and reports an error when saving fails', async () => {
  const page = await renderNotifications({ apns: false, apnsRelay: true, fail: true });
  const toggle = screen.getByRole<HTMLInputElement>('switch', { name: /iPhone notifications/ });

  await page.user.click(toggle);

  await screen.findByText(/Relay failed\./);
  expect(toggle.checked).toBe(false);
});

it('says where alerts go, that the relay keeps nothing and that secrets are hidden', async () => {
  await renderNotifications();

  const said = screen.getByText(/Cloudflare Worker relay and Apple/).textContent;

  expect(said).toMatch(/The relay stores nothing/);
  expect(said).toMatch(/hides what looks like a password, key or token/);
  expect(said).toMatch(/the relay and Apple can read what a Live Activity shows/);
});

it('lists the devices that get notifications and removes one by its id', async () => {
  const page = await renderNotifications();
  const devices = screen.getByRole('list', { name: 'Devices that get notifications' });

  expect(devices.textContent).toMatch(/iPhone app/);

  await page.user.click(screen.getByRole('button', { name: 'Remove iPhone app' }));

  await screen.findByText(/No devices yet/);
  expect(page.removed).toEqual([PHONE.id]);
  expect(screen.queryByRole('list', { name: 'Devices that get notifications' })).toBeNull();
});

const OtherConsumer = () => <output>{String(useNotificationPreference().enabled)}</output>;

it('asks for notification permission only on a click, and tells other consumers once it has it', async () => {
  let permission: NotificationPermission = 'denied';
  let asked = 0;

  Reflect.set(globalThis, 'Notification', {
    requestPermission: async () => {
      asked += 1;

      return permission;
    },
  });
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  restoreAfterTest(() => Reflect.deleteProperty(globalThis, 'Notification'));

  const { user } = await renderWebComponent(
    <>
      <NotificationSettings value={settingsFixture.settings} onChange={() => {}} disabled={false} />
      <OtherConsumer />
    </>,
    {
      handleRequest: ({ url }) =>
        new URL(url).pathname === '/api/push' ? Response.json(view(false)) : undefined,
    },
  );

  const alerts = await screen.findByRole<HTMLInputElement>('switch', { name: /System alerts/ });

  expect(asked).toBe(0);
  await user.click(alerts);
  await screen.findByText(/Notifications are not allowed/);
  expect(asked).toBe(1);
  expect(screen.getByRole('status').textContent).toBe('false');

  permission = 'granted';
  await user.click(alerts);
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('true'));
  expect(alerts.checked).toBe(true);
  expect(screen.queryByText(/Notifications are not allowed/)).toBeNull();
});
