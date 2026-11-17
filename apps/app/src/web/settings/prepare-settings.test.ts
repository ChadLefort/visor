import { expect, it } from 'bun:test';

import { settingsFixture } from './fixtures.test-utils';
import { optionalText, prepareSettings } from './prepare-settings';

it('treats cleared optional values as unset without inventing a source path or enabling a capability', () => {
  expect(optionalText('')).toBeUndefined();
  expect(optionalText('  ')).toBeUndefined();
  expect(optionalText('/fixture/path with spaces')).toBe('/fixture/path with spaces');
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
