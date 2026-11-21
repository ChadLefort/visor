import type { Page } from '@playwright/test';
import { networkHostname } from '@visor/shared/network-names';
import { type SharingView } from '@visor/shared/sharing';
import { expect, fakeBackend, type OpenFixture, test } from '@visor/testing/browser.fixture';

import { phonePage } from '@/server/sharing/phone-page';

import { openSettingsLayout } from '../settings-layout.fixture';

const sharing: SharingView = {
  available: true,
  enabled: true,
  state: 'advertising',
  url: 'https://visor-m3.local:3141',
  name: 'm3',
  hostname: 'visor-m3.local',
  certificate: 'visor',
  phones: 3,
  publishing: 'bonjour',
  macTrust: 'trusted',
};

const nearby = [
  {
    id: 'aaaaaaaaaaaaaaaa',
    name: 'Cake',
    url: 'https://visor-cake.local:3141',
    icon: 'server',
    linked: false,
  },
  { id: 'bbbbbbbbbbbbbbbb', name: 'Studio', url: 'https://visor-studio.local:3141', linked: true },
];

const outgoing = {
  id: 'c'.repeat(32),
  name: 'Cake',
  url: 'https://visor-cake.local:3141',
  icon: 'server',
  code: '482913',
  state: 'confirm',
};

// Settings, Instances with sharing on and two Visors nearby, recording what it sends.
const openInstances = async (page: Page, openFixture: OpenFixture, sent: [string, unknown][]) => {
  let view = sharing;
  let pairing: object = {};

  await fakeBackend(page, async (request) => {
    const { pathname, searchParams } = new URL(request.url);
    const body = request.method === 'POST' ? await request.json() : undefined;

    if (body !== undefined) sent.push([pathname, body]);

    if (pathname === '/api/sharing' && request.method === 'GET') return Response.json(view);

    if (pathname === '/api/sharing/name')
      return request.method === 'GET'
        ? Response.json(
            searchParams.get('name') === 'tower'
              ? { available: false, suggestion: 'tower-2' }
              : { available: true },
          )
        : Response.json(
            (view = {
              ...view,
              name: body.name,
              hostname: networkHostname(body.name),
              url: `https://${networkHostname(body.name)}:3141`,
            }),
          );

    if (pathname === '/api/sharing/nearby') return Response.json(nearby);

    if (pathname === '/api/sharing/phone')
      return Response.json({
        url: 'http://visor-m3.local:3140/phone?code=abcdefghijklmnop',
        until: Date.now() + 600_000,
        svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="5" height="5"/></svg>',
      });

    if (pathname === '/api/link') return Response.json({ linked: false });

    if (pathname === '/api/link/pairing') {
      if (request.method === 'POST') pairing = { outgoing };

      return Response.json(pairing);
    }

    if (pathname === '/api/link/pairing/confirm')
      return Response.json((pairing = { outgoing: { ...outgoing, state: 'waiting' } }));

    return undefined;
  });
  await openSettingsLayout(page, openFixture, 'instances', 1280, 900);
  await expect(page.getByRole('heading', { name: 'Share on this network' })).toBeVisible();
};

test('sharing shows its network name, checks a new one and offers the next free name', async ({
  page,
  openFixture,
}) => {
  const sent: [string, unknown][] = [];

  await openInstances(page, openFixture, sent);

  const share = page.locator('#sharing');

  await expect(share.getByRole('switch', { name: 'Share on this network' })).toBeChecked();
  await expect(share.getByRole('textbox', { name: 'Network name' })).toHaveValue('m3');
  // Whether a name is free only shows while it's being changed.
  await expect(share.getByText('Available')).toHaveCount(0);
  await expect(share.getByRole('link', { name: 'https://visor-m3.local:3141' })).toBeVisible();
  await expect(share.getByText('3 trusted devices')).toBeVisible();

  await share.getByRole('textbox', { name: 'Network name' }).fill('tower');
  await expect(share.getByText('Taken by another device, try visor-tower-2')).toBeVisible();
  // Leaving the field keeps a taken name as a draft rather than saving it.
  await share.getByRole('textbox', { name: 'Network name' }).blur();
  expect(sent.some(([path]) => path === '/api/sharing/name')).toBe(false);
  await share.getByRole('button', { name: 'Use visor-tower-2' }).click();
  await expect.poll(() => sent).toContainEqual(['/api/sharing/name', { name: 'tower-2' }]);
  await expect(share.getByRole('link', { name: 'https://visor-tower-2.local:3141' })).toBeVisible();
});

test('Nearby links a Visor with a code both sides compare', async ({ page, openFixture }) => {
  const sent: [string, unknown][] = [];

  await openInstances(page, openFixture, sent);

  const list = page.locator('#nearby');

  await expect(list.getByText('visor-cake.local')).toBeVisible();
  // Studio is linked already, so its row is in Linked instances instead.
  await expect(list.getByText('Studio')).toHaveCount(0);
  await list.getByRole('button', { name: 'Link Cake' }).click();

  const dialog = page.getByRole('dialog', { name: 'Link Cake?' });

  await expect(dialog.getByText('482 913')).toBeVisible();
  await expect(dialog.getByText('Check this code matches on Cake:')).toBeVisible();
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(dialog.getByText('Waiting for Cake to confirm…')).toBeVisible();
  expect(sent).toContainEqual(['/api/link/pairing', { id: 'aaaaaaaaaaaaaaaa' }]);
  expect(sent).toContainEqual(['/api/link/pairing/confirm', { id: outgoing.id }]);
});

test('Add a phone shows a QR code, and the hint follows the phone', async ({
  page,
  openFixture,
}) => {
  await openInstances(page, openFixture, []);
  await page.getByRole('button', { name: 'Add a phone' }).click();

  const dialog = page.getByRole('dialog', { name: 'Add a phone' });

  await expect(
    dialog.getByRole('img', { name: /QR code for http:\/\/visor-m3\.local:3140/ }),
  ).toBeVisible();
  await expect(
    dialog.getByText("Open it in Safari: other browsers can't install profiles."),
  ).toBeVisible();
  await dialog.getByRole('radio', { name: 'Android or other' }).click({ force: true });
  await expect(dialog.getByText('Open it in Chrome.')).toBeVisible();
  await expect(dialog.getByText('Works once, for 10 minutes.')).toBeVisible();
});

test('the phone setup page fits a phone and walks through the three steps', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.setContent(
    phonePage({
      platform: 'ios',
      name: 'Mac M3',
      url: 'https://visor-m3.local:3141',
      code: 'abcdefghijklmnop',
      fingerprint: 'f'.repeat(64),
      fileName: 'visor-m3.crt',
      nonce: 'fixture',
    }),
  );

  await expect(page.getByRole('heading', { name: 'Set up this iPhone' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download the profile' })).toBeVisible();
  await expect(page.getByText('Turn on full trust')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Visor' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(page.getByRole('link', { name: 'Open in the Visor app' })).toHaveAttribute(
    'href',
    /^visor:\/\/pair\?origin=https%3A%2F%2Fvisor-m3\.local%3A3141&ca=f{64}&code=abcdefghijklmnop$/,
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
