/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import { VM_INSTANCES } from '@visor/shared/link/link-words';

import { renderSettings } from '../settings-page.fixture';
import { fakeSettings } from '../settings-server.fixture';

const SWITCH = new RegExp(`^${VM_INSTANCES.label}`);

const openInstances = async (vm: boolean) => {
  const settings = fakeSettings();

  const page = await renderSettings('/settings/instances', (request) =>
    new URL(request.url).pathname === '/api/tools'
      ? Response.json({ gh: true, cli: [], vm })
      : settings.handleRequest(request),
  );

  return { settings, page };
};

it('lets VMs use other instances only once it’s turned on, and off saves it as absent', async () => {
  const { settings, page } = await openInstances(true);
  const allowed = await screen.findByRole<HTMLInputElement>('switch', { name: SWITCH });

  expect(allowed.checked).toBe(false);
  await page.user.click(allowed);
  await waitFor(() => expect(settings.snapshot().settings.vmsUseInstances).toBe(true));

  await page.user.click(allowed);
  await waitFor(() => expect(settings.saves).toHaveLength(2));
  expect('vmsUseInstances' in (settings.saves[1]?.settings ?? {})).toBe(false);
});

it('offers no such switch without VMs', async () => {
  await openInstances(false);
  await screen.findByRole('textbox', { name: "This instance's name" });
  expect(screen.queryByRole('switch', { name: SWITCH })).toBeNull();
});
