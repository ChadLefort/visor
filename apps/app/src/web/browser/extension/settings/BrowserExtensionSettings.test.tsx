/** @vitest-environment happy-dom */
import { afterEach, expect, it, setSystemTime } from 'bun:test';

import { waitFor } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';
import { toastViews } from '@visor/ui/toast';

import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';

import { BrowserExtensionSettingsFixture } from './BrowserExtensionSettings.fixture';

const code = 'fixture-private-connection-code';

const pairing = {
  id: 'fae3d6c9-f928-4aa3-85f2-32c7f3c905cc',
  extensionId: 'a'.repeat(32),
  createdAt: 1_700_000_000_000,
  revokedAt: null,
};

type Fixture = {
  requests: { method: string; path: string; body?: string }[];
  respond: (request: Request) => Response | Promise<Response>;
};

type Settings = ReturnType<typeof renderComponent>;

const test = (name: string, run: (settings: Settings, fixture: Fixture) => Promise<void>) =>
  it(name, async () => {
    const fixture: Fixture = {
      requests: [],
      respond: () => Response.json({ pairings: [pairing] }),
    };

    const settings = renderComponent(<BrowserExtensionSettingsFixture />, {
      wrapper: PreferencesProvider,
      handleRequest: async (request) => {
        const path = new URL(request.url).pathname;

        if (!path.startsWith('/api/')) return;

        fixture.requests.push({
          method: request.method,
          path,
          ...(request.body ? { body: await request.clone().text() } : {}),
        });

        return fixture.respond(request);
      },
    });

    await run(settings, fixture);
    // None of the section's buttons submit the settings form around it.
    expect(document.querySelector('[aria-label="Settings saves"]')?.textContent).toBe('0');
  });

const button = (label: string) => {
  const found = [...document.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === label,
  );

  if (!found) throw new Error(`Missing button: ${label}`);

  return found;
};

const press = ({ user }: Settings, label: string) => user.click(button(label));

const visible = (text: string) =>
  waitFor(() => expect(document.body.textContent ?? '').toContain(text));

const readCode = () =>
  document.querySelector<HTMLInputElement>('.browser-extension-settings input')?.value ?? null;

const waitForCode = () => waitFor(() => expect(readCode()).toBe(code));

afterEach(() => setSystemTime());

const failure = (message: string) => Response.json({ error: message }, { status: 503 });

const toasted = (detail: string) =>
  waitFor(() =>
    expect(Object.values(toastViews.getState())).toContainEqual(
      expect.objectContaining({
        kind: 'error',
        title: "Couldn't make a connection code",
        detail: expect.stringContaining(detail),
      }),
    ),
  );

test('creates only on request, copies once shown, and forgets the code when settings close', async (settings, fixture) => {
  await visible(pairing.extensionId);
  expect(fixture.requests).toEqual([{ method: 'GET', path: '/api/browser-extension/pairings' }]);
  expect(readCode()).toBeNull();

  const pending = Promise.withResolvers<Response>();

  fixture.respond = (request) =>
    request.method === 'GET' ? Response.json({ pairings: [pairing] }) : pending.promise;
  await press(settings, 'Generate connection code');
  await visible('Generating code…');
  expect(button('Generating code…').disabled).toBe(true);
  pending.resolve(Response.json({ code, expiresAt: Date.now() + 300_000 }));
  await waitForCode();
  await visible('Expires');
  // user-event's clipboard stands in for the system's.
  await press(settings, 'Copy');
  await visible('Copied');
  expect(await navigator.clipboard.readText()).toBe(code);
  expect(JSON.stringify([localStorage, sessionStorage]).includes(code)).toBe(false);

  fixture.respond = () => Response.json({ pairings: [pairing] });
  await press(settings, 'Toggle settings');
  await press(settings, 'Toggle settings');
  await visible('Generate connection code');
  expect(readCode()).toBeNull();
  expect(fixture.requests.filter((request) => request.method !== 'GET')).toEqual([
    {
      method: 'POST',
      path: '/api/browser-extension/pairings',
      body: JSON.stringify({ approve: true }),
    },
  ]);
});

test('says in a toast when a code fails, rejects a non-JSON response, and hides an expired code', async (settings, fixture) => {
  await visible(pairing.extensionId);
  fixture.respond = () => failure('Could not generate a connection code.');
  await press(settings, 'Generate connection code');
  await toasted('Could not generate a connection code.');
  expect(readCode()).toBeNull();

  fixture.respond = () =>
    new Response('<html>Unexpected page</html>', { headers: { 'Content-Type': 'text/html' } });
  await press(settings, 'Generate connection code');
  await toasted('The server returned an unexpected response.');
  expect(readCode()).toBeNull();

  // Short enough to expire within a wait. The clock stops, so the code shows first however slow
  // the render, and its timer still runs.
  setSystemTime(new Date());
  fixture.respond = (request) =>
    Response.json(
      request.method === 'GET' ? { pairings: [pairing] } : { code, expiresAt: Date.now() + 300 },
    );
  await press(settings, 'Generate connection code');
  await waitForCode();
  await visible('This connection code has expired.');
  expect(readCode()).toBeNull();

  fixture.respond = (request) =>
    Response.json(
      request.method === 'GET'
        ? { pairings: [pairing] }
        : { code: `${code}-already-expired`, expiresAt: Date.now() - 1 },
    );
  await press(settings, 'Generate connection code');
  await visible('This connection code has expired.');
  expect(readCode()).toBeNull();
});

test('requires confirmation to revoke, keeps failed revocations retryable, and refreshes connections', async (settings, fixture) => {
  await visible(pairing.extensionId);
  await press(settings, 'Revoke');
  await visible('Revoke extension access?');
  await press(settings, 'Cancel');
  expect(fixture.requests.filter((request) => request.method !== 'GET')).toHaveLength(0);

  fixture.respond = () => failure('Could not revoke this extension.');
  await press(settings, 'Revoke');
  await press(settings, 'Revoke access');
  await visible('Could not revoke this extension.');
  expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
  await visible(pairing.extensionId);

  const pending = Promise.withResolvers<Response>();

  fixture.respond = (request) =>
    request.method === 'GET' ? Response.json({ pairings: [] }) : pending.promise;
  await press(settings, 'Revoke access');
  await visible('Revoking…');
  expect(button('Cancel').disabled).toBe(true);
  pending.resolve(Response.json({ revoked: true }));
  await visible('No extensions connected.');
  await waitFor(() => expect(document.querySelector('[role="alertdialog"]')).toBeNull());
  expect(fixture.requests.filter((request) => request.method !== 'GET')).toEqual([
    { method: 'DELETE', path: `/api/browser-extension/pairings/${pairing.id}` },
    { method: 'DELETE', path: `/api/browser-extension/pairings/${pairing.id}` },
  ]);
});

test('retries a failed connection list without generating a code', async (settings, fixture) => {
  await visible(pairing.extensionId);
  fixture.respond = () => failure('Connected extensions are unavailable.');
  await press(settings, 'Toggle settings');
  await press(settings, 'Toggle settings');
  await visible('Connected extensions are unavailable.');
  fixture.respond = () => Response.json({ pairings: [] });
  await press(settings, 'Try again');
  await visible('No extensions connected.');
  expect(fixture.requests.every((request) => request.method === 'GET')).toBe(true);
  expect(readCode()).toBeNull();
});
