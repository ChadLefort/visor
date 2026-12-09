import { expect, test } from 'bun:test';

import {
  HOME_ASSISTANT_FINGERPRINT,
  HOME_ASSISTANT_VOICE_PATH,
  HOME_ASSISTANT_VOICE_REPLY_MS,
  HomeAssistantSetupCodeSchema,
} from './home-assistant';
import contract from './home-assistant-voice.fixtures.json';

test('Visor serves the voice contract the Home Assistant integration expects', () => {
  expect(HOME_ASSISTANT_VOICE_PATH).toBe(contract.voicePath);
  expect(HOME_ASSISTANT_VOICE_REPLY_MS).toBe(contract.replyWithinSeconds * 1000);
  expect(HOME_ASSISTANT_FINGERPRINT.source).toBe(contract.fingerprintPattern);
});

test.each(contract.setupCodes)('setup code: $name', ({ code, valid }) => {
  expect(HomeAssistantSetupCodeSchema.safeParse(code).success).toBe(valid);
});
