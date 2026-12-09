/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { encodeExtensionCode } from '@visor/shared/browser/browser-extension';
import { renderComponent, restoreAfterTest } from '@visor/testing/render.fixture';

import type { PopupRequest } from '../popup-protocol';
import type { PairingDraft } from '../protocol';
import { CapturePopup } from './CapturePopup';

const PAIRING = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  origin: 'http://127.0.0.1:3141',
  name: 'Mac Studio',
};

const CODE = encodeExtensionCode({ origin: PAIRING.origin, claim: 'a'.repeat(43) });

type Options = {
  access?: boolean;
  checking?: boolean;
  prompt?: 'grant' | 'deny' | 'close';
  draft?: PairingDraft;
  connecting?: boolean;
  pairError?: string;
};

const fakeChrome = (options: Options) => {
  const fixture = { commands: [] as PopupRequest[], prompts: [] as string[][] };
  let pairing: typeof PAIRING | null = null;
  let draft = options.draft ?? null;
  let access = options.access ?? false;

  const answer = (command: PopupRequest) => {
    fixture.commands.push(command);

    if (command.action === 'pair-status') return { ok: true, pairing };

    if (command.action === 'pair-draft') {
      return { ok: true, draft, connecting: options.connecting ?? false };
    }

    if (command.action === 'save-draft') {
      draft = command.code ? { code: command.code, error: null } : null;

      return { ok: true, draft, connecting: false };
    }

    if (command.action === 'pair') {
      if (options.pairError) return { ok: false, error: options.pairError };

      pairing = PAIRING;
      draft = null;

      return { ok: true, pairing };
    }

    if (command.action === 'instances') return { ok: true, instances: [] };

    return { ok: false, error: `Unexpected ${command.action}` };
  };

  const listeners = { addListener: () => {}, removeListener: () => {} };

  Reflect.set(globalThis, 'chrome', {
    runtime: { sendMessage: async (command: PopupRequest) => answer(command) },
    permissions: {
      contains: () => (options.checking ? new Promise(() => {}) : Promise.resolve(access)),
      request: ({ origins }: { origins: string[] }) => {
        fixture.prompts.push(origins);

        // Chrome's prompt closing the popup leaves this unanswered.
        if (options.prompt === 'close') return new Promise(() => {});

        access = options.prompt === 'grant';

        return Promise.resolve(access);
      },
    },
    tabs: {
      query: async () => [{ id: 7, url: 'https://source.example/page' }],
      onRemoved: listeners,
      onUpdated: listeners,
    },
  });
  restoreAfterTest(() => Reflect.deleteProperty(globalThis, 'chrome'));

  return fixture;
};

const open = async (options: Options = {}) => {
  const fixture = fakeChrome(options);

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });

  const popup = renderComponent(<CapturePopup />, { queryClient });
  const field = await popup.findByLabelText('Connection code');

  return { ...popup, fixture, field };
};

type Popup = Awaited<ReturnType<typeof open>>;

const paste = async ({ user, field }: Popup, code = CODE) => {
  await user.click(field);
  await user.paste(code);
};

const primary = (popup: Popup) => popup.container.querySelector('.button-primary');

const sent = ({ fixture }: Popup, action: PopupRequest['action']) =>
  fixture.commands.filter((command) => command.action === action);

test('asks for the code first, then access to the backend it names', async () => {
  const popup = await open();

  expect(primary(popup)?.textContent).toBe('Connect');
  expect(primary(popup)?.hasAttribute('disabled')).toBe(true);
  await paste(popup);
  await waitFor(() => expect(primary(popup)?.textContent).toBe('Allow access to 127.0.0.1'));
  expect(sent(popup, 'save-draft')).toEqual([{ action: 'save-draft', code: CODE }]);
  expect(popup.getByText(PAIRING.origin)).toBeTruthy();
});

test('a code pasted with spaces around it is saved without them', async () => {
  const popup = await open();

  await paste(popup, `  ${CODE} `);
  await waitFor(() => expect(primary(popup)?.textContent).toBe('Allow access to 127.0.0.1'));
  expect(sent(popup, 'save-draft')).toEqual([{ action: 'save-draft', code: CODE }]);
});

test('Connect stays disabled while Chrome checks access to the backend', async () => {
  const popup = await open({ checking: true });

  await paste(popup);
  await popup.findByText(PAIRING.origin);
  expect(primary(popup)?.textContent).toBe('Connect');
  expect(primary(popup)?.hasAttribute('disabled')).toBe(true);
});

test('a malformed code is flagged and never asks Chrome for access', async () => {
  const popup = await open({ prompt: 'grant' });

  await paste(popup, 'not-a-code');
  await popup.findByText('Paste a valid connection code from Visor.');
  expect(primary(popup)?.hasAttribute('disabled')).toBe(true);
  expect(popup.fixture.prompts).toEqual([]);
});

test('granting access in the popup connects straight away', async () => {
  const popup = await open({ prompt: 'grant' });

  await paste(popup);
  await popup.user.click(await popup.findByRole('button', { name: 'Allow access to 127.0.0.1' }));
  await popup.findByText(`Paired with ${PAIRING.name}`);
  expect(popup.fixture.prompts).toEqual([['http://127.0.0.1/*']]);
  expect(sent(popup, 'pair')).toEqual([{ action: 'pair', code: CODE }]);
});

test('access already granted skips straight to Connect', async () => {
  const popup = await open({ access: true });

  await paste(popup);
  await popup.user.click(await popup.findByRole('button', { name: 'Connect' }));
  await popup.findByText(`Paired with ${PAIRING.name}`);
  expect(popup.fixture.prompts).toEqual([]);
});

test('denied access says so and never pairs', async () => {
  const popup = await open({ prompt: 'deny' });

  await paste(popup);
  await popup.user.click(await popup.findByRole('button', { name: 'Allow access to 127.0.0.1' }));
  expect((await popup.findByRole('alert')).textContent).toContain(
    'Chrome didn’t allow access to 127.0.0.1.',
  );
  expect(primary(popup)?.textContent).toBe('Allow access to 127.0.0.1');
  expect(sent(popup, 'pair')).toEqual([]);
});

test('a reopened popup resumes the saved code at the step it reached', async () => {
  const closed = await open({ prompt: 'close' });

  await paste(closed);
  await closed.user.click(await closed.findByRole('button', { name: 'Allow access to 127.0.0.1' }));
  expect(sent(closed, 'pair')).toEqual([]);
  closed.unmount();

  const reopened = await open({ draft: { code: CODE, error: null } });

  expect((reopened.field as HTMLInputElement).value).toBe(CODE);
  await waitFor(() => expect(primary(reopened)?.textContent).toBe('Allow access to 127.0.0.1'));
});

test('a reopened popup shows the worker still connecting after the grant', async () => {
  const popup = await open({ access: true, connecting: true, draft: { code: CODE, error: null } });

  await waitFor(() => expect(primary(popup)?.textContent).toBe('Connecting…'));
  expect(primary(popup)?.hasAttribute('disabled')).toBe(true);
  expect(popup.field.hasAttribute('disabled')).toBe(true);
});

test('a reopened popup shows the worker connecting before any code is typed', async () => {
  const popup = await open({ connecting: true });

  await waitFor(() => expect(primary(popup)?.textContent).toBe('Connecting…'));
  expect(popup.field.hasAttribute('disabled')).toBe(true);
});

test.each([
  'The connection code is invalid, expired or already used. Generate a new one in Visor Settings › Browser extension.',
  'Cannot reach Visor. Check that the paired backend is running and host access is allowed.',
])('a failed pairing keeps the code and explains: %s', async (error) => {
  const resumed = await open({ access: true, draft: { code: CODE, error } });

  expect((await resumed.findByRole('alert')).textContent).toBe(error);
  expect(primary(resumed)?.textContent).toBe('Connect');
  resumed.unmount();

  const pressed = await open({ access: true, pairError: error });

  await paste(pressed);
  await pressed.user.click(await pressed.findByRole('button', { name: 'Connect' }));
  expect((await pressed.findByRole('alert')).textContent).toBe(error);
  expect((pressed.field as HTMLInputElement).value).toBe(CODE);
});
