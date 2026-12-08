import { expect, test } from 'bun:test';

import {
  HOME_ASSISTANT_VOICE_PATH,
  HOME_ASSISTANT_VOICE_REPLY_MS,
  HomeAssistantSetupCodeSchema,
} from './home-assistant';
import contract from './home-assistant-voice.fixtures.json';

test('Visor serves the voice contract the Home Assistant integration expects', () => {
  const code = { url: 'https://visor.local:3141', fingerprint: 'AA:BB' };

  expect(HOME_ASSISTANT_VOICE_PATH).toBe(contract.voicePath);
  expect(HOME_ASSISTANT_VOICE_REPLY_MS).toBe(contract.replyWithinSeconds * 1000);
  expect(
    HomeAssistantSetupCodeSchema.safeParse({ ...code, key: `${contract.keyPrefix}abc` }).success,
  ).toBe(true);
  expect(HomeAssistantSetupCodeSchema.safeParse({ ...code, key: 'pdv_abc' }).success).toBe(false);
});
