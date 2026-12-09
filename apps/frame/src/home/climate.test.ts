import { expect, it } from 'bun:test';

import { fixtureHome } from '../testing/sections.fixture';
import { choiceLayout, climateReading } from './climate';

const thermostat = fixtureHome().entities.find(({ id }) => id === 'climate.thermostat');

if (!thermostat) throw new Error('The fixture has no thermostat.');

it('reads the temperature now and the humidity', () => {
  expect(climateReading(thermostat)).toBe('72° now, 41% humidity');
  expect(climateReading({ ...thermostat, humidity: undefined })).toBe('72° now');
});

it('lays out choices in one row only when every name fits whole', () => {
  expect(choiceLayout(['Off', 'Heat', 'Cool'], 376)).toEqual({ kind: 'segments' });
  expect(choiceLayout(['On', 'Auto', 'Diffuse'], 376)).toEqual({ kind: 'segments' });
  expect(
    choiceLayout(
      ['No hold', 'Hold until', 'Permanent hold', 'Temporary hold', 'Vacation hold'],
      376,
    ),
  ).toEqual({ kind: 'chips', columns: 2 });
  expect(choiceLayout(['Home', 'Away', 'Eco', 'Boost', 'Comfort', 'Sleep'], 376)).toEqual({
    kind: 'chips',
    columns: 3,
  });
  // The row shares its width evenly: one word widens its segment, but several words wrap.
  expect(choiceLayout(['Quiet', 'Balanced', 'Turbo', 'Max', 'Max+'], 456)).toEqual({
    kind: 'segments',
  });
  expect(choiceLayout(['Vacuum', 'Vacuum and mop', 'Mop'], 456)).toEqual({
    kind: 'chips',
    columns: 2,
  });
});
