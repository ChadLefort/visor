import type { Page } from '@playwright/test';
import { networkHostname } from '@visor/shared/network-names';
import { type SharingView } from '@visor/shared/sharing';
import { expect, fakeBackend, type OpenFixture, test } from '@visor/testing/browser.fixture';

import { openSettingsLayout } from '../settings-layout.fixture';

const sharing: SharingView = {
  available: true,
  enabled: true,
  state: 'advertising',
  url: 'https://visor-loft.local:3141',
  name: 'loft',
  hostname: 'visor-loft.local',
  certificate: 'visor',
  phones: 3,
  publishing: 'bonjour',
  macTrust: 'trusted',
  authority: `1a2b3c4d5e6f7a8b${'0'.repeat(48)}`,
};

const ANNEX_CA = `9f8e7d6c5b4a3210${'0'.repeat(48)}`;

const nearby = [
  {
    id: 'aaaaaaaaaaaaaaaa',
    name: 'Annex',
    url: 'https://visor-annex.local:3141',
    icon: 'server',
    ca: ANNEX_CA,
    linked: false,
  },
  {
    id: 'bbbbbbbbbbbbbbbb',
    name: 'Studio',
    url: 'https://visor-studio.local:3141',
    ca: 'b'.repeat(64),
    linked: true,
  },
];

const outgoing = {
  id: 'c'.repeat(32),
  name: 'Annex',
  url: 'https://visor-annex.local:3141',
  icon: 'server',
  code: '482913',
  state: 'confirm',
};

const openInstances = async (
  page: Page,
  openFixture: OpenFixture,
  sent: [string, unknown][],
  width = 1280,
) => {
  let view = sharing;
  let pairing: object = { incoming: [] };

  await fakeBackend(page, async (request) => {
    const { pathname, searchParams } = new URL(request.url);
    const text = request.method === 'POST' ? await request.text() : '';
    const body = text ? JSON.parse(text) : undefined;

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
        url: `http://visor-loft.local:3140/phone?code=abcdefghijklmnop&ca=${sharing.authority}`,
        fingerprint: sharing.authority,
        until: Date.now() + 600_000,
        svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="5" height="5"/></svg>',
      });

    if (pathname === '/api/link') return Response.json({ linked: false });

    if (pathname === '/api/link/pairing') {
      if (request.method === 'POST') pairing = { outgoing, incoming: [] };

      return Response.json(pairing);
    }

    if (pathname === '/api/link/pairing/ready') return Response.json(pairing);

    return undefined;
  });
  await openSettingsLayout(page, openFixture, 'instances', width, 900);
  await expect(page.getByRole('heading', { name: 'Share on this network' })).toBeVisible();

  return {
    /** Annex's owner approved there, as this one's next look at linking finds. */
    approved: () => {
      pairing = { outgoing: { ...outgoing, state: 'waiting' }, incoming: [] };
    },
  };
};

test('sharing shows its network name, checks a new one and offers the next free name', async ({
  page,
  openFixture,
}) => {
  const sent: [string, unknown][] = [];

  await openInstances(page, openFixture, sent);

  const share = page.locator('#sharing');

  await expect(share.getByRole('switch', { name: 'Share on this network' })).toBeChecked();
  await expect(share.getByRole('textbox', { name: 'Network name' })).toHaveValue('loft');
  await expect(share.getByText('Available')).toHaveCount(0);
  await expect(share.getByRole('link', { name: 'https://visor-loft.local:3141' })).toBeVisible();
  await expect(share.getByText('Certificate 1a2b 3c4d 5e6f 7a8b')).toBeVisible();
  await expect(share.getByText('3 trusted devices')).toBeVisible();

  await share.getByRole('textbox', { name: 'Network name' }).fill('tower');
  await expect(share.getByText('Taken by another device, try visor-tower-2')).toBeVisible();
  await share.getByRole('textbox', { name: 'Network name' }).blur();
  expect(sent.some(([path]) => path === '/api/sharing/name')).toBe(false);
  await share.getByRole('button', { name: 'Use visor-tower-2' }).click();
  await expect.poll(() => sent).toContainEqual(['/api/sharing/name', { name: 'tower-2' }]);
  await expect(share.getByRole('link', { name: 'https://visor-tower-2.local:3141' })).toBeVisible();
});

test('Nearby links a Visor once its owner approves the code it shows there too', async ({
  page,
  openFixture,
}) => {
  const sent: [string, unknown][] = [];
  const { approved } = await openInstances(page, openFixture, sent);
  const list = page.locator('#nearby');

  await expect(list.getByText('visor-annex.local · certificate 9f8e 7d6c 5b4a 3210')).toBeVisible();
  await expect(list.getByText('Studio')).toHaveCount(0);
  await list.getByRole('button', { name: 'Link Annex' }).click();

  const dialog = page.getByRole('dialog', { name: 'Link Annex?' });

  await expect(dialog.getByText('482 913')).toBeVisible();
  await expect(dialog.getByText('Approve it on Annex if it shows the same code:')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Link' })).toHaveCount(0);
  expect(sent).toContainEqual([
    '/api/link/pairing',
    { id: 'aaaaaaaaaaaaaaaa', ca: ANNEX_CA, url: 'https://visor-annex.local:3141' },
  ]);

  // Approved on Annex, this one moves on by itself.
  approved();
  await expect(dialog.getByText('Annex approved. Waiting for it to join…')).toBeVisible();
});

for (const [device, width] of [
  ['a phone', 390],
  ['a desktop', 1280],
] as const)
  test(`a Nearby row keeps its Link button in line with its text on ${device}`, async ({
    page,
    openFixture,
  }) => {
    await openInstances(page, openFixture, [], width);

    const row = page.locator('#nearby li', { hasText: 'Annex' });

    const [name, button, box] = await Promise.all([
      row.getByText('Annex', { exact: true }).boundingBox(),
      row.getByRole('button', { name: 'Link Annex' }).boundingBox(),
      row.boundingBox(),
    ]);

    if (!name || !button || !box) throw new Error('The Nearby row isn’t laid out.');

    // Under the text on a phone, beside it on a desktop, and never past the row's edges.
    if (width === 390) expect(Math.round(button.x)).toBe(Math.round(name.x));
    else expect(button.y).toBeLessThan(name.y + name.height);

    expect(button.x).toBeGreaterThanOrEqual(box.x);
    expect(button.x + button.width).toBeLessThanOrEqual(box.x + box.width);
  });

test('Add a phone shows a QR code, and the hint follows the phone', async ({
  page,
  openFixture,
}) => {
  await openInstances(page, openFixture, []);
  await page.getByRole('button', { name: 'Add a phone' }).click();

  const dialog = page.getByRole('dialog', { name: 'Add a phone' });

  await expect(
    dialog.getByRole('img', { name: /QR code for http:\/\/visor-loft\.local:3140/ }),
  ).toBeVisible();
  await expect(
    dialog.getByText("Open it in Safari: other browsers can't install profiles."),
  ).toBeVisible();
  await dialog.getByRole('radio', { name: 'Android or other' }).click({ force: true });
  await expect(dialog.getByText('Open it in Chrome.')).toBeVisible();
  await expect(dialog.getByText(/Certificate 1a2b 3c4d 5e6f 7a8b\./)).toBeVisible();
  await expect(dialog.getByText('Works once, for 10 minutes.')).toBeVisible();
});
