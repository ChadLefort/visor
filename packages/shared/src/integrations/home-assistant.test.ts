import { expect, test } from 'bun:test';

import {
  HOME_ASSISTANT_VOICE_PATH,
  HOME_ASSISTANT_VOICE_REPLY_MS,
  HomeAssistantSetupCodeSchema,
} from './home-assistant';
import contract from './home-assistant-voice.fixtures.json';

test('Visor serves the voice contract the Home Assistant integration expects', () => {
  expect(HOME_ASSISTANT_VOICE_PATH).toBe(contract.voicePath);
  expect(HOME_ASSISTANT_VOICE_REPLY_MS).toBe(contract.replyWithinSeconds * 1000);
});

test('a setup code takes the fingerprints the integration takes', () => {
  const integration = new RegExp(contract.fingerprintPattern);
  const pairs = (count: number, pair = 'AB') => Array(count).fill(pair).join(':');

  for (const fingerprint of [
    pairs(32),
    pairs(31),
    pairs(33),
    pairs(32, 'ab'),
    pairs(32, 'G0'),
    `${pairs(32)}:`,
    pairs(32).replaceAll(':', '-'),
  ]) {
    const code = { url: 'https://visor.local:3141', key: 'vsv_abc', fingerprint };

    expect(HomeAssistantSetupCodeSchema.safeParse(code).success).toBe(
      integration.test(fingerprint),
    );
  }
});

test.each(contract.setupCodes)('setup code: $name', ({ code, valid }) => {
  expect(HomeAssistantSetupCodeSchema.safeParse(code).success).toBe(valid);
});
