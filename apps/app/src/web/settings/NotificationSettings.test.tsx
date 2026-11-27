/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { PushSettingsView } from '@visor/shared/push';
import { Toasts } from '@visor/ui/Toasts';

import { renderWebComponent } from '@/web/testing/render.fixture';

import { settingsFixture } from './fixtures.test-utils';
import { NotificationSettings } from './NotificationSettings';

const view = (apns: boolean, apnsRelay = true, forward?: string): PushSettingsView => ({
  publicKey: 'vapid',
  devices: 1,
  apns,
  ...(apnsRelay ? { apnsRelay: true } : {}),
  ...(forward ? { forward } : {}),
});

const renderNotifications = async (
  initial: { apns: boolean; apnsRelay?: boolean; forward?: string; fail?: boolean } = {
    apns: false,
    apnsRelay: true,
  },
) => {
  const toggles: boolean[] = [];
  let enabled = initial.apns;

  const page = await renderWebComponent(
    <>
      <NotificationSettings value={settingsFixture.settings} onChange={() => {}} disabled={false} />
      <Toasts />
    </>,
    {
      handleRequest: async (request) => {
        const { pathname } = new URL(request.url);

        if (pathname === '/api/push')
          return Response.json(view(enabled, initial.apnsRelay ?? true, initial.forward));

        if (pathname === '/api/push/apns/enabled') {
          if (initial.fail) return Response.json({ error: 'Relay failed.' }, { status: 500 });

          const body = (await request.json()) as { enabled: boolean };

          toggles.push(body.enabled);
          enabled = body.enabled;

          return Response.json(view(enabled, initial.apnsRelay ?? true, initial.forward));
        }

        return undefined;
      },
    },
  );

  await screen.findByText(initial.forward ? /forwards its notifications/ : /1 device gets them/);

  return { ...page, toggles };
};

it('renders System alerts above iPhone notifications and toggles the push relay', async () => {
  const page = await renderNotifications({ apns: false, apnsRelay: true });
  const switches = screen.getAllByRole('switch');
  const system = screen.getByRole('switch', { name: /System alerts/ });
  const toggle = screen.getByRole('switch', { name: /iPhone notifications/ }) as HTMLInputElement;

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

  const unavailable = screen.getByRole('switch', {
    name: /iPhone notifications/,
  }) as HTMLInputElement;

  expect(unavailable.disabled).toBe(true);
  withoutRelay.unmount();

  await renderNotifications({
    apns: false,
    apnsRelay: true,
    forward: 'https://lead.example.com',
  });

  const forwarded = screen.getByRole('switch', {
    name: /iPhone notifications/,
  }) as HTMLInputElement;

  expect(forwarded.disabled).toBe(true);
});

it('keeps the iPhone toggle off and reports an error when saving fails', async () => {
  const page = await renderNotifications({ apns: false, apnsRelay: true, fail: true });
  const toggle = screen.getByRole('switch', { name: /iPhone notifications/ }) as HTMLInputElement;

  await page.user.click(toggle);

  await screen.findByText(/Relay failed\./);
  expect(toggle.checked).toBe(false);
});
