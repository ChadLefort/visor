import { expect, it } from 'bun:test';

import {
  changePortRange,
  optionalText,
  portCount,
  portRangeProblem,
  prepareSettings,
  rebaseSettings,
} from './draft';
import { settingsFixture } from './fixtures.test-utils';

it('treats cleared optional values as unset without inventing a source path or enabling a capability', () => {
  expect(optionalText('')).toBeUndefined();
  expect(optionalText('  ')).toBeUndefined();
  expect(optionalText('/fixture/path with spaces')).toBe('/fixture/path with spaces');
});

it('requires both port bounds instead of silently filling a permission range', () => {
  expect(changePortRange(undefined, 'min', 55_000)).toEqual({ min: 55_000, max: Number.NaN });
  expect(changePortRange({ min: 55_000, max: 55_999 }, 'max', 55_020)).toEqual({
    min: 55_000,
    max: 55_020,
  });
  expect(changePortRange({ min: Number.NaN, max: 55_999 }, 'max', Number.NaN)).toBeUndefined();
});

it('counts a port range and says what is wrong with one, for the pair as a whole', () => {
  expect(portCount({ min: 3000, max: 3999 })).toBe(1000);
  expect(portCount({ min: 3000, max: 3000 })).toBe(1);
  expect(portCount({ min: 3000, max: Number.NaN })).toBeUndefined();
  expect(portCount({ min: 4000, max: 3000 })).toBeUndefined();

  expect(portRangeProblem(undefined)).toBeUndefined();
  expect(portRangeProblem({ min: 3000, max: 3999 })).toBeUndefined();
  expect(portRangeProblem({ min: 3000, max: Number.NaN })).toBe(
    'Set the last port too, or clear both for the default range.',
  );
  expect(portRangeProblem({ min: Number.NaN, max: 3999 })).toBe(
    'Set the first port too, or clear both for the default range.',
  );
  expect(portRangeProblem({ min: 4000, max: 3999 })).toBe(
    "The first port can't be above the last.",
  );
  expect(portRangeProblem({ min: 3000, max: 4000 })).toBe('Use 1,000 ports at most.');
});

it('drops instance rows left blank and trims what was typed, keeping each badge', () => {
  const prepared = prepareSettings({
    ...settingsFixture.settings,
    instances: [
      { name: ' Tower ', url: ' https://visor-tower.example.com/ ', icon: 'ubuntu' },
      { name: 'Mac', url: 'https://pi-mac.example.com', color: '#f44336' },
      { name: '', url: '  ' },
    ],
  });

  expect(prepared.instances).toEqual([
    { name: 'Tower', url: 'https://visor-tower.example.com', icon: 'ubuntu' },
    { name: 'Mac', url: 'https://pi-mac.example.com', color: '#f44336' },
  ]);
  expect(
    prepareSettings({ ...settingsFixture.settings, instances: [{ name: '', url: '' }] }).instances,
  ).toBeUndefined();
});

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
