/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';

import { renderSettings } from '../settings-page.fixture';
import { fakeSettings } from '../settings-server.fixture';
import { ANNEX_CA, outgoing, sharing, sharingBackend } from './sharing.fixture';

const openInstances = async (
  initial = sharing,
  desktop: Parameters<typeof renderSettings>[3] = undefined,
) => {
  const backend = sharingBackend(initial);

  const settings = fakeSettings();

  const view = await renderSettings(
    '/settings/instances',
    async (request) => (await backend.handle(request)) ?? settings.handleRequest(request),
    undefined,
    desktop,
  );

  await screen.findByRole('heading', { name: 'Share on this network' });

  const share = within(view.element('#sharing'));

  return { ...view, share, sent: backend.sent };
};

const bar = () => within(screen.getByRole('region', { name: 'Save settings' }));

const saveChanges = async (user: { click: (element: Element) => Promise<void> }) =>
  user.click(await waitFor(() => bar().getByRole('button', { name: 'Save changes' })));

it('sharing shows its network name, checks a new one and offers the next free name', async () => {
  const { share, user, sent } = await openInstances();
  const name = share.getByRole<HTMLInputElement>('textbox', { name: 'Network name' });

  expect(
    share.getByRole<HTMLInputElement>('switch', { name: 'Share on this network' }).checked,
  ).toBe(true);
  expect(name.value).toBe('loft');
  expect(share.queryByText('Available')).toBeNull();
  await share.findByRole('link', { name: 'https://visor-loft.local:3141' });
  expect(share.getByText('Certificate 1a2b 3c4d 5e6f 7a8b')).toBeTruthy();
  expect(share.getByText('3 trusted devices')).toBeTruthy();

  await user.clear(name);
  await user.type(name, 'tower');
  await share.findByText('Taken by another device, try visor-tower-2');
  await user.tab();
  await waitFor(() => bar().getByText('Unsaved: Network name'));
  await saveChanges(user);
  await bar().findByText('That network name is taken. Pick one that shows Available.');

  await user.click(share.getByRole('button', { name: 'Use visor-tower-2' }));
  await share.findByText('Available');
  expect(sent.some(([path]) => path === '/api/sharing/name')).toBe(false);
  await saveChanges(user);
  await waitFor(() => expect(sent).toContainEqual(['/api/sharing/name', { name: 'tower-2' }]));
  await share.findByRole('link', { name: 'https://visor-tower-2.local:3141' });
});

it('a rename the group refuses says why, keeps what was typed and leaves the old name working', async () => {
  const { share, user } = await openInstances();
  const name = share.getByRole<HTMLInputElement>('textbox', { name: 'Network name' });

  await user.clear(name);
  await user.type(name, 'attic');
  await share.findByText('Available');
  await saveChanges(user);

  await screen.findByText(/so this instance keeps its current name/);
  expect(name.value).toBe('attic');
  expect(bar().getByText('Unsaved: Network name')).toBeTruthy();
});

it('an own address waits for Save, and stays in the field once saved', async () => {
  const { share, user, sent } = await openInstances();

  await user.click(share.getByRole('button', { name: 'Use my own address instead' }));

  const address = await share.findByRole<HTMLInputElement>('textbox', { name: 'Address' });

  await user.clear(address);
  await user.type(address, 'https://visor.home.lan');
  await waitFor(() => bar().getByText('Unsaved: Own address'));
  expect(sent.some(([path]) => path === '/api/sharing/address')).toBe(false);

  await saveChanges(user);
  await waitFor(() =>
    expect(sent).toContainEqual(['/api/sharing/address', { address: 'https://visor.home.lan' }]),
  );
  expect(share.getByRole<HTMLInputElement>('textbox', { name: 'Address' }).value).toBe(
    'https://visor.home.lan',
  );
});

it("a linked Mac shows the address its group reaches it at, and why its name can't change", async () => {
  const { share, user } = await openInstances({
    ...sharing,
    url: 'https://loft.home.example',
    ownAddress: 'https://loft.home.example',
    addressFromGroup: true,
    nameLocked:
      "The linked group knows this instance as visor-loft.local, so the name stays while it's linked.",
  });

  expect(share.getByRole('textbox', { name: 'Network name' }).hasAttribute('disabled')).toBe(true);
  expect(share.getByText(/so the name stays while it/)).toBeTruthy();
  await user.click(share.getByRole('button', { name: 'How to change a locked network name' }));
  expect(
    (await screen.findByRole('dialog', { name: 'How to change a locked network name' }))
      .textContent,
  ).toContain('so renaming it would cut them off');
  await user.keyboard('{Escape}');
  expect(share.getByRole<HTMLInputElement>('textbox', { name: 'Address' }).value).toBe(
    'https://loft.home.example',
  );
  expect(share.getByText(/Your linked instances reach this Mac here/)).toBeTruthy();
  expect(share.queryByRole('button', { name: /Go back to/ })).toBeNull();
});

it('Nearby links a Visor once its owner confirms the code on both', async () => {
  const { element, user, sent } = await openInstances();
  const list = within(element('#nearby'));

  await list.findByText('visor-annex.local · certificate 9f8e 7d6c 5b4a 3210');
  expect(list.queryByText('Studio')).toBeNull();
  await user.click(list.getByRole('button', { name: 'Link Annex' }));

  const dialog = within(await screen.findByRole('dialog', { name: 'Link Annex?' }));

  await dialog.findByText('482 913');
  expect(
    dialog.getByText(
      'Check that Annex shows this code, then press Codes match here and Approve there:',
    ),
  ).toBeTruthy();
  expect(sent).toContainEqual([
    '/api/link/pairing',
    { id: 'aaaaaaaaaaaaaaaa', ca: ANNEX_CA, url: 'https://visor-annex.local:3141' },
  ]);

  await user.click(dialog.getByRole('button', { name: 'Codes match' }));
  await dialog.findByText('Waiting for Annex to approve and join…');
  expect(sent).toContainEqual(['/api/link/pairing/match', { id: outgoing.id }]);
});

it('Add a phone shows a QR code, and the hint follows the phone', async () => {
  const { user } = await openInstances();

  await user.click(await screen.findByRole('button', { name: 'Add a phone' }));

  const dialog = within(await screen.findByRole('dialog', { name: 'Add a phone' }));

  await dialog.findByRole('img', { name: /QR code for http:\/\/10\.0\.1\.30:3140/ });
  expect(
    dialog.getByText("Open it in Safari: other browsers can't install profiles."),
  ).toBeTruthy();
  await user.click(dialog.getByRole('radio', { name: 'Android or other' }));
  await dialog.findByText('Open it in Chrome.');
  expect(dialog.getByText(/Certificate 1a2b 3c4d 5e6f 7a8b\./)).toBeTruthy();
  expect(dialog.getByText('Works once, for 10 minutes.')).toBeTruthy();
});

it('the Windows app offers to connect WSL to the network, once Visor is shared', async () => {
  let connects = 0;

  const connectNetwork = () => {
    connects += 1;
  };

  const { share, user } = await openInstances(
    { ...sharing, publishing: 'none', macTrust: 'unavailable' },
    { connectNetwork },
  );

  expect(share.queryByText(/Install Avahi/)).toBeNull();
  await user.click(await share.findByRole('button', { name: 'Connect to your network' }));
  expect(connects).toBe(1);
});

it('elsewhere, a machine without Avahi says what to install', async () => {
  const { share } = await openInstances({ ...sharing, publishing: 'none' });

  await share.findByText(/Install Avahi/);
  expect(share.queryByRole('button', { name: 'Connect to your network' })).toBeNull();
});
