import { afterEach, beforeEach, expect, test } from 'bun:test';

import type { Application } from '~/server/runtime/application';
import { openTemporaryApplication } from '~/server/runtime/temporary-application.fixture';

import { listenChoice, voiceChoice } from './choices';

let app: Application;
let close: () => Promise<void>;

beforeEach(async () => {
  ({ app, close } = await openTemporaryApplication());
});

afterEach(() => close());

test('Visor speaks as GLaDOS until the owner picks HAL 9000, and every device sees the choice', async () => {
  expect((await app.dashboard()).speech?.voice).toBe('glados');
  expect((await app.speech.status()).voice).toBe('glados');

  expect(await voiceChoice.save(app.context, 'hal')).toBe('hal');
  expect((await app.dashboard()).speech?.voice).toBe('hal');
  expect((await app.speech.status()).voice).toBe('hal');

  expect(await voiceChoice.save(app.context, 'glados')).toBe('glados');
});

test('Listen starts off, and the saved choice reaches every device through the dashboard', async () => {
  expect((await app.dashboard()).speech?.listen).toBe(false);
  expect(await listenChoice.save(app.context, true)).toBe(true);
  expect((await app.dashboard()).speech?.listen).toBe(true);
  expect(await listenChoice.save(app.context, false)).toBe(false);
});
