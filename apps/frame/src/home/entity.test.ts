import { expect, it } from 'bun:test';

import { fixtureHome, fixtureSheetEntities } from '../testing/sections.fixture';
import { codeFor, hasSheet, isArmed, lastedSince, lockCall, stateText, tint } from './entity';
import { powerText } from './power';

const byId = (id: string) => {
  const found = fixtureHome().entities.find((entity) => entity.id === id);

  if (!found) throw new Error(`No fixture entity ${id}`);

  return found;
};

it('says a fan by its speed, a vacuum by its phase, and either as unavailable when it is', () => {
  const device = byId('light.porch');
  const fan = { ...device, kind: 'fan' as const, speeds: 4, percentage: 50 };
  const vacuum = { ...device, kind: 'vacuum' as const, state: 'docked', battery: 87 };

  expect(stateText({ ...fan, state: 'on' })).toBe('Speed 2 of 4');
  expect(stateText({ ...fan, state: 'off' })).toBe('Off');
  expect(stateText(vacuum)).toBe('Docked, 87%');
  expect(stateText({ ...fan, state: 'unavailable' })).toBe('Unavailable');
  expect(stateText({ ...vacuum, state: 'unknown' })).toBe('Unavailable');
});

it('unlocks a locked lock and locks any other', () => {
  expect(lockCall(byId('lock.front_door'))).toEqual({
    entity: 'lock.front_door',
    service: 'unlock',
  });
  expect(lockCall({ ...byId('lock.front_door'), state: 'unlocked' }).service).toBe('lock');
});

it('tints a bulb color for what sits on it', () => {
  expect(tint('#ffd9a8', 0.14)).toBe('rgba(255, 217, 168, 0.14)');
});

const NOW = Date.parse('2026-11-12T17:30:00');

const sheetEntity = (id: string) => {
  const found = fixtureSheetEntities(NOW).find((entity) => entity.id === id);

  if (!found) throw new Error(`No sheet entity ${id}`);

  return found;
};

it('says how long a state has lasted, then since when once it passes an hour', () => {
  const coffee = sheetEntity('switch.coffee');

  expect(lastedSince(coffee, 'on', NOW)).toBe('On for 12 m');
  expect(lastedSince(coffee, 'unavailable', NOW)).toBeUndefined();
  expect(lastedSince(sheetEntity('person.resident'), 'home', NOW)).toMatch(/^Home since 3:00\sPM$/);
  expect(lastedSince({ ...coffee, since: undefined }, 'on', NOW)).toBeUndefined();
  expect(stateText({ ...sheetEntity('person.resident'), state: 'not_home' })).toBe('Away');
  expect(stateText({ ...sheetEntity('person.resident'), state: 'Work' })).toBe('Work');
});

it('says a switch draws kilowatts from a thousand watts', () => {
  expect(powerText({ value: 1200, unit: 'W' })).toBe('1.2 kW');
  expect(powerText({ value: 4.25, unit: 'W' })).toBe('4.3 W');
  expect(powerText({ value: 0.8, unit: 'kW' })).toBe('0.8 kW');
});

it("asks an alarm's code to disarm, and to arm only when it wants one then", () => {
  const alarm = sheetEntity('alarm.home');

  expect(isArmed(alarm)).toBe(false);
  expect(isArmed({ ...alarm, state: 'armed_night' })).toBe(true);
  expect(isArmed({ ...alarm, state: 'triggered' })).toBe(true);
  expect(codeFor(alarm, true)).toBeUndefined();
  expect(codeFor(alarm, false)).toBe('number');
  expect(codeFor({ ...alarm, codeToArm: true }, true)).toBe('number');
  expect(codeFor({ ...alarm, code: undefined }, false)).toBeUndefined();
});

it('opens a sheet for the smaller kinds and the covers that ask first', () => {
  expect(hasSheet(sheetEntity('alarm.home'))).toBe(true);
  expect(hasSheet(byId('cover.garage'))).toBe(true);
  expect(hasSheet(byId('cover.study_desk'))).toBe(false);
  expect(hasSheet(byId('light.porch'))).toBe(false);
});
