/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';
import { renderComponent } from '@visor/testing/render.fixture';
import { Toasts } from '@visor/ui/Toasts';

import { DeviceWorkspace, openDevicePanel } from './DevicePane.fixture';
import { devicesBackend, phone, tools } from './devices-backend.fixture';

const open = (setup: Parameters<typeof devicesBackend>[0]) => {
  const backend = devicesBackend(setup);

  act(openDevicePanel);

  return {
    ...renderComponent(
      <>
        <DeviceWorkspace />
        <Toasts />
      </>,
      { handleRequest: backend.handleRequest },
    ),
    ...backend,
  };
};

const stage = () => document.querySelector('.device-stage')?.textContent ?? '';

test('says what to install when the machine has no simulators', async () => {
  open({ list: { devices: [], tools: tools() } });

  await waitFor(() => expect(stage()).toContain('No devices'));
  expect(stage()).toContain('install Xcode');
  expect(screen.queryByRole('button', { name: 'Home' })).toBeNull();
});

test('says in a toast when input fails, and closes it once later input goes through', async () => {
  const page = open({
    list: { devices: [phone(true)], tools: tools('/Applications/Xcode.app') },
    inputFailures: 1,
  });

  const home = await screen.findByRole('button', { name: 'Home' });
  const failed = () => screen.queryByRole('alertdialog', { name: /^Couldn't send that to / });

  await page.user.click(home);
  await waitFor(() => expect(failed()?.textContent).toContain('could not do that'));
  // The screen stays as it was; only the toast says so.
  expect(stage()).not.toContain('could not do that');
  await page.user.click(home);
  await waitFor(() => expect(failed()).toBeNull());
  expect(page.posted).toHaveLength(2);
});

test('closes its input failure when the pane goes', async () => {
  const page = open({
    list: { devices: [phone(true)], tools: tools('/Applications/Xcode.app') },
    inputFailures: 1,
  });

  await page.user.click(await screen.findByRole('button', { name: 'Home' }));
  await waitFor(() =>
    expect(screen.queryByRole('alertdialog', { name: /^Couldn't send that to / })).not.toBeNull(),
  );
  act(() => page.rerender(<Toasts />));
  await waitFor(() =>
    expect(screen.queryByRole('alertdialog', { name: /^Couldn't send that to / })).toBeNull(),
  );
});
