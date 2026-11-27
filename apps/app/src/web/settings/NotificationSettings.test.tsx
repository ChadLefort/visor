/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { PushSettingsView } from '@visor/shared/push';
import { Toasts } from '@visor/ui/Toasts';

import { renderWebComponent } from '@/web/testing/render.fixture';

import { settingsFixture } from './fixtures.test-utils';
import { NotificationSettings } from './NotificationSettings';

const view = (
  apns: boolean,
  apnsRelay = true,
  extra?: Partial<PushSettingsView>,
): PushSettingsView => ({
  publicKey: 'vapid',
  devices: 1,
  apns,
  ...(apnsRelay ? { apnsRelay: true } : {}),
  ...extra,
});

const renderNotifications = async (
  initial: { apns: boolean; apnsRelay?: boolean; fail?: boolean } = {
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
          return Response.json(view(enabled, initial.apnsRelay ?? true));

        if (pathname === '/api/push/apns/enabled') {
          if (initial.fail) return Response.json({ error: 'Relay failed.' }, { status: 500 });

          const body = (await request.json()) as { enabled: boolean };

          toggles.push(body.enabled);
          enabled = body.enabled;

          return Response.json(view(enabled, initial.apnsRelay ?? true));
        }

        return undefined;
      },
    },
  );

  await screen.findByText(/1 device gets them/);

  return { ...page, toggles };
};

it('renders System alerts above iPhone notifications and toggles the Cloudflare Worker relay', async () => {
  const page = await renderNotifications({ apns: false, apnsRelay: true });
  const switches = screen.getAllByRole('switch');

  expect(switches[0]?.getAttribute('name')).toBe('push.system');
  expect(switches[1]?.getAttribute('name')).toBe('push.apns');

  const toggle = screen.getByRole('switch', { name: /iPhone notifications/ }) as HTMLInputElement;

  expect(toggle.checked).toBe(false);
  expect(document.body.textContent).toContain('Cloudflare Worker relay');

  await page.user.click(toggle);

  await waitFor(() => expect(toggle.checked).toBe(true));
  expect(page.toggles).toEqual([true]);

  await page.user.click(toggle);

  await waitFor(() => expect(toggle.checked).toBe(false));
  expect(page.toggles).toEqual([true, false]);
});

it('disables the iPhone toggle when no push relay is configured on the server', async () => {
  await renderNotifications({ apns: false, apnsRelay: false });

  const toggle = screen.getByRole('switch', { name: /iPhone notifications/ });

  expect((toggle as HTMLInputElement).disabled).toBe(true);
  expect(document.body.textContent).toContain('no push relay URL is configured');
});
