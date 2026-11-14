import { expect, it } from 'bun:test';

import { applyHomeAssistantUpdate } from './config';

it('keeps tokens only for the exact saved origin and preserves voice settings', () => {
  const current = { url: 'https://home.example', token: 'saved', voiceKeyHash: 'hash', fast: true };

  expect(applyHomeAssistantUpdate(current, { url: 'https://home.example/path' })).toEqual(current);
  expect(applyHomeAssistantUpdate(current, { url: 'https://other.example' })).toEqual({
    url: 'https://other.example',
    voiceKeyHash: 'hash',
    fast: true,
  });
  expect(
    applyHomeAssistantUpdate(current, { url: current.url, removeToken: true }).token,
  ).toBeUndefined();
  expect(
    applyHomeAssistantUpdate(current, { url: 'https://other.example', token: ' replacement ' })
      .token,
  ).toBe('replacement');
  expect(
    applyHomeAssistantUpdate({ ...current, url: current.url + '/' }, { url: current.url }).token,
  ).toBeUndefined();
});

it('keeps the Voice PE ring choices unless the update sends new ones', () => {
  const voicePe = { enabled: true, idle: 'glow', brightness: 30 } as const;
  const current = { url: 'https://home.example', voicePe };

  expect(applyHomeAssistantUpdate(current, { url: current.url }).voicePe).toEqual(voicePe);
  expect(
    applyHomeAssistantUpdate(current, {
      url: current.url,
      voicePe: { ...voicePe, enabled: false },
    }).voicePe,
  ).toEqual({ ...voicePe, enabled: false });
});
