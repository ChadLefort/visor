/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { ApnsKey, PushSettingsView } from '@visor/shared/push';
import { Toasts } from '@visor/ui/Toasts';

import { renderWebComponent } from '@/web/testing/render.fixture';

import { ApnsKeySettings } from './ApnsKeySettings';

// Not a real key: only its shape matters here.
const PEM = '-----BEGIN PRIVATE KEY-----\nZml4dHVyZS1vbmx5\n-----END PRIVATE KEY-----';

const view = (apns: boolean): PushSettingsView => ({ publicKey: 'vapid', devices: 0, apns });

type Backend = { apns: boolean; refuse?: string };

const renderKey = async (backend: Backend) => {
  const saved: ApnsKey[] = [];
  let removed = 0;

  const page = await renderWebComponent(
    <>
      <ApnsKeySettings />
      <Toasts />
    </>,
    {
      handleRequest: async (request) => {
        const { pathname } = new URL(request.url);

        if (pathname === '/api/push') return Response.json(view(backend.apns));

        if (pathname === '/api/push/apns/key') {
          if (backend.refuse) return Response.json({ error: backend.refuse }, { status: 400 });

          saved.push((await request.json()) as ApnsKey);
          backend.apns = true;

          return Response.json(view(true));
        }

        if (pathname === '/api/push/apns/key/remove') {
          removed++;
          backend.apns = false;

          return Response.json(view(false));
        }

        return undefined;
      },
    },
  );

  await screen.findByText(/A key is saved|No key yet/);

  return { ...page, saved, removed: () => removed };
};

const field = (name: string) => screen.getByRole('textbox', { name });

const fill = async ({ user }: { user: Awaited<ReturnType<typeof renderKey>>['user'] }) => {
  await user.click(field('Push key'));
  await user.paste(PEM);
  await user.type(field('Key ID'), ' ABC123DEFG ');
  await user.type(field('Team ID'), 'DEF456GHIJ');
  await user.type(field('Bundle ID'), 'com.example.visor');
};

it('saves the key, then shows only that one is saved, never the key', async () => {
  const page = await renderKey({ apns: false });
  const save = screen.getByRole('button', { name: 'Save key' });

  expect(save.hasAttribute('disabled')).toBe(true);

  await page.user.type(field('Key ID'), 'short');

  expect(screen.getByText(/Paste the whole .p8 file/)).toBeTruthy();

  await page.user.clear(field('Key ID'));
  await fill(page);
  await page.user.click(save);

  await waitFor(() => expect(screen.getByText(/A key is saved/)).toBeTruthy());
  expect(page.saved).toEqual([
    { key: PEM, keyId: 'ABC123DEFG', teamId: 'DEF456GHIJ', topic: 'com.example.visor' },
  ]);
  expect((field('Push key') as HTMLTextAreaElement).value).toBe('');
  expect(field('Push key').getAttribute('placeholder')).toBe(
    'Saved. Paste a new key to replace it.',
  );
  expect(document.body.textContent).not.toContain('Zml4dHVyZS1vbmx5');
  expect(screen.getByRole('button', { name: 'Replace key' })).toBeTruthy();
});

it('keeps the draft and says why when the server refuses the key', async () => {
  const page = await renderKey({ apns: false, refuse: "That isn't an APNs signing key." });

  await fill(page);
  await page.user.click(screen.getByRole('button', { name: 'Save key' }));

  await waitFor(() => expect(document.body.textContent).toContain("Couldn't save the push key"));
  expect(document.body.textContent).toContain("That isn't an APNs signing key.");
  expect((field('Push key') as HTMLTextAreaElement).value).toBe(PEM);
  expect(screen.getByText(/No key yet/)).toBeTruthy();
});

it('removes a saved key once the owner confirms', async () => {
  const page = await renderKey({ apns: true });
  const ask = () => page.user.click(screen.getByRole('button', { name: 'Remove key' }));

  await ask();
  await page.user.click(
    within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }),
  );

  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(page.removed()).toBe(0);

  await ask();
  await page.user.click(
    within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove key' }),
  );

  await waitFor(() => expect(screen.getByText(/No key yet/)).toBeTruthy());
  expect(page.removed()).toBe(1);
  expect(screen.queryByRole('button', { name: 'Remove key' })).toBeNull();
});
