/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { QueryClient } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { renderComponent, restoreAfterTest } from '@visor/testing/render.fixture';

import type { ConnectionState, PopupRequest } from '../popup-protocol';
import { CapturePopup } from './CapturePopup';

const PAIRING = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  origin: 'http://127.0.0.1:3141',
  name: 'Mac Studio',
};

const BINDING = {
  tabId: 7,
  sourceOrigin: 'https://source.example',
  pairingId: PAIRING.id,
  receiverId: '550e8400-e29b-41d4-a716-446655440001',
  origin: PAIRING.origin,
  key: 'fixture-conversation',
  title: 'Fixture conversation',
};

const OFF: ConnectionState['control'] = { enabled: false, status: 'off', error: null };

type Options = {
  controlError?: boolean;
  deferControl?: boolean;
  deferCapture?: boolean;
  control?: ConnectionState['control'];
};

// The popup's side of Chrome, connected to a conversation in tab 7, answering as the worker does.
const fakeChrome = (options: Options) => {
  const fixture = {
    commands: [] as PopupRequest[],
    finishEnable: undefined as (() => void) | undefined,
    finishCapture: undefined as (() => void) | undefined,
  };

  let state: ConnectionState = {
    binding: BINDING,
    picking: false,
    error: null,
    control: options.control ?? OFF,
  };

  const deferred = (reply: unknown, finish: 'finishEnable' | 'finishCapture') =>
    new Promise((resolve) => {
      fixture[finish] = () => resolve(reply);
    });

  const answer = (command: PopupRequest) => {
    fixture.commands.push(command);

    if (command.action === 'pair-status') return { ok: true, pairing: PAIRING };

    if (command.action === 'instances')
      return {
        ok: true,
        instances: [
          {
            name: PAIRING.name,
            url: PAIRING.origin,
            color: '#000000',
            icon: 'apple',
            availability: 'available',
          },
        ],
      };

    if (command.action === 'capture' && options.deferCapture)
      return deferred({ ok: true, state }, 'finishCapture');

    if (command.action === 'set-control') {
      if (options.controlError) return { ok: false, error: 'Fixture control refusal' };

      state = {
        ...state,
        control: {
          enabled: command.enabled,
          status: command.enabled ? 'ready' : 'off',
          error: null,
        },
      };

      const reply = { ok: true, state };

      return command.enabled && options.deferControl ? deferred(reply, 'finishEnable') : reply;
    }

    return { ok: true, state };
  };

  const listeners = { addListener: () => {}, removeListener: () => {} };

  Reflect.set(globalThis, 'chrome', {
    runtime: { sendMessage: async (command: PopupRequest) => answer(command) },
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

  // As the popup's own client sets it up.
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });

  const popup = renderComponent(<CapturePopup />, { queryClient });

  await waitFor(() => expect(control()).not.toBeNull());

  return { ...popup, fixture };
};

type Popup = Awaited<ReturnType<typeof open>>;

const control = () => document.querySelector<HTMLInputElement>('[role="switch"]');

const checked = (value: boolean) => waitFor(() => expect(control()?.checked).toBe(value));

// Space on the focused switch, as a keyboard user turns it.
const toggle = async ({ user }: Popup) => {
  act(() => control()?.focus());
  await user.keyboard(' ');
};

const commands = ({ fixture }: Popup) =>
  fixture.commands.filter((command) => command.action === 'set-control');

const settled = () =>
  waitFor(() => expect(document.querySelector('.agent-control .pending')).toBeNull());

test('agent control is off until explicitly enabled, supports keyboard revocation, and never captures or sends', async () => {
  const popup = await open();

  await checked(false);
  expect(commands(popup)).toEqual([]);
  await toggle(popup);
  await checked(true);
  await settled();
  await toggle(popup);
  await checked(false);
  await settled();
  expect(commands(popup)).toEqual([
    { action: 'set-control', tabId: 7, enabled: true },
    { action: 'set-control', tabId: 7, enabled: false },
  ]);
  expect(
    popup.fixture.commands.some((command) => ['capture', 'pick', 'send'].includes(command.action)),
  ).toBe(false);
});

test('turning control on names the conversation and host it can act on', async () => {
  const popup = await open();

  await checked(false);
  expect(document.querySelector('.control-on')).toBeNull();
  await toggle(popup);
  await checked(true);
  await settled();
  expect(document.querySelector('.agent-control [role="status"]')?.textContent).toBe(
    'On: Fixture conversation can click, type and submit on source.example',
  );
  await toggle(popup);
  await checked(false);
  await settled();
  expect(document.querySelector('.control-on')).toBeNull();
});

test('refused agent access stays off and shows an error without automatic retries', async () => {
  const popup = await open({ controlError: true });

  await checked(false);
  await toggle(popup);
  await waitFor(() =>
    expect(document.querySelector('.agent-control [role="alert"]')?.textContent).toContain(
      'Fixture control refusal',
    ),
  );
  await settled();
  await checked(false);
  expect(commands(popup)).toEqual([{ action: 'set-control', tabId: 7, enabled: true }]);
});

test('a late enable reply cannot turn control back on after a newer disconnect', async () => {
  const popup = await open({ deferControl: true });

  await checked(false);
  await toggle(popup);
  await waitFor(() => expect(popup.fixture.finishEnable).toBeFunction());
  await checked(true);
  expect(control()?.disabled).toBe(false);
  await toggle(popup);
  await checked(false);
  await settled();
  await act(async () => popup.fixture.finishEnable?.());
  await waitFor(() =>
    expect(
      popup.fixture.commands.filter((command) => command.action === 'status').length,
    ).toBeGreaterThanOrEqual(3),
  );
  await checked(false);
  expect(commands(popup)).toEqual([
    { action: 'set-control', tabId: 7, enabled: true },
    { action: 'set-control', tabId: 7, enabled: false },
  ]);
});

test.each(['capture', 'agent'] as const)(
  'control can be revoked while %s activity is pending',
  async (activity) => {
    const popup = await open({
      deferCapture: true,
      control: { enabled: true, status: activity === 'agent' ? 'working' : 'ready', error: null },
    });

    await checked(true);

    if (activity === 'capture') {
      const capture = [...document.querySelectorAll('button')].find(
        (button) => button.textContent?.trim() === 'Capture page',
      );

      if (!capture) throw new Error('Capture page is missing.');

      await popup.user.click(capture);
      await waitFor(() => expect(popup.fixture.finishCapture).toBeFunction());
    }

    expect(control()?.disabled).toBe(false);
    await toggle(popup);
    await checked(false);
    await settled();
    expect(commands(popup)).toEqual([{ action: 'set-control', tabId: 7, enabled: false }]);

    if (activity !== 'capture') return;

    await act(async () => popup.fixture.finishCapture?.());
    await waitFor(() =>
      expect(document.querySelector('.capture-result')?.textContent).toStartWith(
        'Capture added to draft.',
      ),
    );
  },
);
