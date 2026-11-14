import { expect, it } from 'bun:test';

import { fixtureHome } from '../testing/sections.fixture';
import { choiceLayout, climateReading, climateStatus, humanize } from './climate';

const thermostat = fixtureHome().entities.find(({ id }) => id === 'climate.thermostat');

if (!thermostat) throw new Error('The fixture has no thermostat.');

it("says Home Assistant's names as words in sentence case", () => {
  expect(humanize('heat_cool')).toBe('Heat and cool');
  expect(humanize('fan_only')).toBe('Fan only');
  expect(humanize('NoHold')).toBe('No hold');
  expect(humanize('PermanentHold')).toBe('Permanent hold');
  expect(humanize('VacationHold')).toBe('Vacation hold');
  expect(humanize('diffuse')).toBe('Diffuse');
  expect(humanize('locked')).toBe('Locked');
});

it('follows the action first, then the mode', () => {
  // The owner's: cooling mode, idle.
  expect(climateStatus(thermostat)).toEqual({
    icon: 'snowflake',
    tone: 'quiet',
    text: 'Idle, cool at 71°',
  });
  expect(climateStatus({ ...thermostat, hvacAction: 'cooling' })).toEqual({
    icon: 'snowflake',
    tone: 'cool',
    text: 'Cooling to 71°',
  });
  expect(climateStatus({ ...thermostat, state: 'heat', hvacAction: 'heating' })).toEqual({
    icon: 'flame',
    tone: 'heat',
    text: 'Heating to 71°',
  });
  expect(climateStatus({ ...thermostat, state: 'heat_cool', hvacAction: 'idle' }).icon).toBe(
    'thermometer',
  );
  expect(climateStatus({ ...thermostat, state: 'fan_only', hvacAction: undefined }).icon).toBe(
    'fan',
  );
  expect(climateStatus({ ...thermostat, state: 'dry', hvacAction: 'idle' }).icon).toBe('droplet');
  expect(climateStatus({ ...thermostat, state: 'off', hvacAction: 'off' })).toEqual({
    icon: 'power',
    tone: 'quiet',
    text: 'Off',
  });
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
