/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { FrameSettingsView } from '@visor/frame-shared/wire/frame';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { useFrameSettings } from './frame-hooks';
import {
  frameApp,
  frameBackend,
  frameUpdatable,
  frameView,
} from './frame-settings-backend.fixture';
import { FrameAppCard } from './FrameAppCard';

const device = frameUpdatable.devices[0];
const name = device?.name ?? '';

const Card = () => {
  const view = useFrameSettings().data;

  return view ? <FrameAppCard view={view} /> : null;
};

const openCard = async (view: FrameSettingsView, saved: unknown[] = []) => {
  const rendered = await renderWebComponent(<Card />, { handleRequest: frameBackend(saved, view) });
  const card = within(await screen.findByRole('region', { name: 'Frame app' }));

  return { ...rendered, card, saved };
};

const status = (card: ReturnType<typeof within>) =>
  within(card.getByRole('listitem')).getByRole('status').textContent;

const update = (card: ReturnType<typeof within>) =>
  card.getByRole('button', { name: `Update ${name}` });

const apk = (text: string, fileName: string) =>
  new File([text], fileName, { type: 'application/vnd.android.package-archive' });

it('takes the frame app’s APK and says what Visor holds', async () => {
  const { card, user, saved } = await openCard(frameView);
  const input = () => document.querySelector<HTMLInputElement>('input[type=file]');

  expect(card.getByText('No APK yet')).toBeTruthy();
  expect(status(card)).toBe('Add the frame app’s APK first.');
  expect(update(card).hasAttribute('disabled')).toBe(true);

  await user.upload(input()!, apk('words, not an APK', 'not-an-app.apk'));
  await card.findByText('That file isn’t an APK: it isn’t a ZIP archive.');

  const real = apk('PK\u0003\u0004 the rest of an APK', 'Visor-Frame-2.1.0.apk');

  await user.upload(input()!, real);
  await card.findByText(/^2\.1\.0 · build 20100 · signed 430F70E2…050B · added /);
  expect(card.getByRole('button', { name: 'Replace the APK' })).toBeTruthy();
  expect(saved.at(-1)).toEqual({ uploaded: real.size });
  // oxlint-disable-next-line visor/comments -- a frame reports its own build
  // The frame in this view doesn't say its build, so Android can't be promised anything.
  expect(status(card)).toContain('hasn’t said which build');
  expect(update(card).hasAttribute('disabled')).toBe(true);
});

it('sends one frame the update and shows where it stands', async () => {
  const { card, user, saved } = await openCard(frameUpdatable);

  expect(card.getByText('Runs 2.0.2 · build 20002 · signed 430F70E2…050B')).toBeTruthy();
  expect(status(card)).toBe('Ready to update to 2.1.0.');
  await user.click(update(card));
  await waitFor(() => expect(saved.at(-1)).toEqual({ update: device?.id }));
  await waitFor(() => expect(status(card)).toBe('Sent 2.1.0. Waiting for the frame to fetch it.'));
});

it('says why Android would refuse an APK instead of sending it', async () => {
  const signedElsewhere = {
    ...frameUpdatable,
    devices: frameUpdatable.devices.map((item) => ({ ...item, signer: 'b'.repeat(64) })),
  };

  const first = await openCard(signedElsewhere);

  expect(status(first.card)).toContain('signed with the same key');
  expect(update(first.card).hasAttribute('disabled')).toBe(true);
  first.unmount();

  const newer = {
    ...frameUpdatable,
    devices: frameUpdatable.devices.map((item) => ({ ...item, build: 30_000 })),
  };

  const { card } = await openCard(newer);

  expect(status(card)).toContain('older than the app on the frame');
  expect(update(card).hasAttribute('disabled')).toBe(true);
  expect(card.queryByRole('checkbox')).toBeNull();
});

it('reinstalls the version a frame runs only when asked', async () => {
  const same = {
    ...frameUpdatable,
    devices: frameUpdatable.devices.map((item) => ({ ...item, build: frameApp.versionCode })),
  };

  const { card, user, saved } = await openCard(same);

  expect(status(card)).toBe('The frame already runs this version.');
  expect(update(card).hasAttribute('disabled')).toBe(true);
  await user.click(card.getByText('Reinstall this version'));
  await waitFor(() => expect(update(card).hasAttribute('disabled')).toBe(false));
  await user.click(update(card));
  await waitFor(() => expect(saved.at(-1)).toEqual({ update: device?.id, reinstall: true }));
});
