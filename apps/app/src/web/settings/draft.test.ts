import { expect, it } from 'bun:test';

import { rebaseSettings } from './draft';
import { settingsFixture } from './fixtures.test-utils';

it('moves a draft onto newer saved settings, keeping its own edits and taking the rest', () => {
  const base = settingsFixture.settings;
  const draft = { ...base, port: 5500, botChatRetentionDays: 7 };
  const saved = { ...base, automaticRunsPaused: true, botChatRetentionDays: 7 };

  expect(rebaseSettings(draft, base, saved)).toEqual({
    ...base,
    port: 5500,
    botChatRetentionDays: 7,
    automaticRunsPaused: true,
  });
});

it('stops at a newer save that changed one of the draft’s settings another way', () => {
  const base = settingsFixture.settings;

  expect(
    rebaseSettings({ ...base, port: 5500 }, base, { ...base, port: 5600, fastMode: true }),
  ).toBeUndefined();
});
