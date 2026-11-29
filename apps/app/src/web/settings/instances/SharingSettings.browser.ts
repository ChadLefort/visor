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
  usualHost: 'visor-loft.local',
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
  initial = sharing,
) => {
  let view = initial;
  let pairing: object = { incoming: [] };

  await fakeBackend(page, async (request) => {
    const { pathname, searchParams } = new URL(request.url);
    const text = request.method === 'POST' ? await request.text() : '';
    const body = text ? JSON.parse(text) : undefined;

    if (body !== undefined) sent.push([pathname, body]);

    if (pathname === '/api/sharing' && request.method === 'GET') return Response.json(view);

    if (pathname === '/api/sharing/name' && body?.name === 'attic')
      return Response.json(
        {
          error:
            "The linked group couldn't sign a certificate for visor-attic.local yet, so this instance keeps its current name. Try again in a minute.",
          code: 'invalid-request',
        },
        { status: 400 },
      );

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

    if (pathname === '/api/sharing/address')
      return Response.json(
        (view = {
          ...view,
          ...(body.address ? { ownAddress: body.address, url: body.address } : {}),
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

    if (pathname === '/api/link/pairing/match')
      return Response.json(
        (pairing = { outgoing: { ...outgoing, state: 'waiting' }, incoming: [] }),
      );

    return undefined;
  });
  await openSettingsLayout(page, openFixture, 'instances', width, 900);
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
  await expect(share.getByRole('textbox', { name: 'Network name' })).toHaveValue('loft');
  await expect(share.getByText('Available')).toHaveCount(0);
  await expect(share.getByRole('link', { name: 'https://visor-loft.local:3141' })).toBeVisible();
  await expect(share.getByText('Certificate 1a2b 3c4d 5e6f 7a8b')).toBeVisible();
  await expect(share.getByText('3 trusted devices')).toBeVisible();

  await share.getByRole('textbox', { name: 'Network name' }).fill('tower');
  await expect(share.getByText('Taken by another device, try visor-tower-2')).toBeVisible();
  await share.getByRole('textbox', { name: 'Network name' }).blur();

  // A typed name waits for Save, and a taken one can't be saved.
  const bar = page.getByRole('region', { name: 'Save settings' });

  await expect(bar.getByText('Unsaved: Network name')).toBeVisible();
  await bar.getByRole('button', { name: 'Save changes' }).click();
  await expect(
    bar.getByText('That network name is taken. Pick one that shows Available.'),
  ).toBeVisible();

  await share.getByRole('button', { name: 'Use visor-tower-2' }).click();
  await expect(share.getByText('Available')).toBeVisible();
  expect(sent.some(([path]) => path === '/api/sharing/name')).toBe(false);
  await bar.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => sent).toContainEqual(['/api/sharing/name', { name: 'tower-2' }]);
  await expect(share.getByRole('link', { name: 'https://visor-tower-2.local:3141' })).toBeVisible();
});

test('a rename the group refuses says why, keeps what was typed and leaves the old name working', async ({
  page,
  openFixture,
}) => {
  await openInstances(page, openFixture, []);

  const share = page.locator('#sharing');
  const name = share.getByRole('textbox', { name: 'Network name' });

  await name.fill('attic');
  await expect(share.getByText('Available')).toBeVisible();
  await page
    .getByRole('region', { name: 'Save settings' })
    .getByRole('button', { name: 'Save changes' })
    .click();

  await expect(page.getByText(/so this instance keeps its current name/)).toBeVisible();
  await expect(name).toHaveValue('attic');
  await expect(
    page.getByRole('region', { name: 'Save settings' }).getByText('Unsaved: Network name'),
  ).toBeVisible();
});

test('an own address waits for Save, and stays in the field once saved', async ({
  page,
  openFixture,
}) => {
  const sent: [string, unknown][] = [];

  await openInstances(page, openFixture, sent);

  const share = page.locator('#sharing');
  const bar = page.getByRole('region', { name: 'Save settings' });

  await share.getByRole('button', { name: 'Use my own address instead' }).click();
  await share.getByRole('textbox', { name: 'Address' }).fill('https://visor.home.lan');
  await expect(bar.getByText('Unsaved: Own address')).toBeVisible();
  expect(sent.some(([path]) => path === '/api/sharing/address')).toBe(false);

  await bar.getByRole('button', { name: 'Save changes' }).click();
  await expect
    .poll(() => sent)
    .toContainEqual(['/api/sharing/address', { address: 'https://visor.home.lan' }]);
  await expect(share.getByRole('textbox', { name: 'Address' })).toHaveValue(
    'https://visor.home.lan',
  );
});

test("a linked Mac shows the address its group reaches it at, and why its name can't change", async ({
  page,
  openFixture,
}) => {
  await openInstances(page, openFixture, [], 1280, {
    ...sharing,
    url: 'https://loft.home.example',
    ownAddress: 'https://loft.home.example',
    addressFromGroup: true,
    nameLocked:
      "The linked group knows this instance as visor-loft.local, so the name stays while it's linked.",
  });

  const share = page.locator('#sharing');

  await expect(share.getByRole('textbox', { name: 'Network name' })).toBeDisabled();
  await expect(share.getByText('so the name stays while it')).toBeVisible();
  await share.getByRole('button', { name: 'How to change a locked network name' }).click();
  await expect(
    page.getByRole('dialog', { name: 'How to change a locked network name' }),
  ).toContainText('so renaming it while linked would cut them off');
  await page.keyboard.press('Escape');
  await expect(share.getByRole('textbox', { name: 'Address' })).toHaveValue(
    'https://loft.home.example',
  );
  await expect(share.getByText('Your linked instances reach this Mac here')).toBeVisible();
  await expect(share.getByRole('button', { name: /Go back to/ })).toHaveCount(0);
});

test('Nearby links a Visor once its owner confirms the code on both', async ({
  page,
  openFixture,
}) => {
  const sent: [string, unknown][] = [];

  await openInstances(page, openFixture, sent);

  const list = page.locator('#nearby');

  await expect(list.getByText('visor-annex.local · certificate 9f8e 7d6c 5b4a 3210')).toBeVisible();
  await expect(list.getByText('Studio')).toHaveCount(0);
  await list.getByRole('button', { name: 'Link Annex' }).click();

  const dialog = page.getByRole('dialog', { name: 'Link Annex?' });

  await expect(dialog.getByText('482 913')).toBeVisible();
  await expect(
    dialog.getByText(
      'Check that Annex shows this code, then press Codes match here and Approve there:',
    ),
  ).toBeVisible();
  expect(sent).toContainEqual([
    '/api/link/pairing',
    { id: 'aaaaaaaaaaaaaaaa', ca: ANNEX_CA, url: 'https://visor-annex.local:3141' },
  ]);

  await dialog.getByRole('button', { name: 'Codes match' }).click();
  await expect(dialog.getByText('Waiting for Annex to approve and join…')).toBeVisible();
  expect(sent).toContainEqual(['/api/link/pairing/match', { id: outgoing.id }]);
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
