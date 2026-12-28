import { expect, test } from 'bun:test';

import type { EntityState } from './client';
import { guardedBy } from './guarded';

const entity = (entity_id: string, attributes: Record<string, unknown> = {}): EntityState => ({
  entity_id,
  state: 'on',
  attributes,
});

const STATES = [
  entity('light.desk'),
  entity('light.downstairs', { entity_id: ['light.desk'] }),
  entity('lock.front', { friendly_name: 'Front door' }),
  entity('lock.back', { friendly_name: 'Back door' }),
  entity('group.locks', { entity_id: ['lock.front', 'lock.back'] }),
  entity('alarm_control_panel.house', { friendly_name: 'House alarm' }),
  entity('cover.garage', { friendly_name: 'Garage', device_class: 'garage' }),
  entity('cover.blinds', { device_class: 'blind' }),
  entity('scene.away', { entity_id: ['light.desk', 'lock.front'] }),
  entity('scene.movie', { entity_id: ['light.desk', 'cover.blinds'] }),
  entity('script.goodnight', { friendly_name: 'Good night' }),
  entity('script.movie', { friendly_name: 'Movie' }),
  entity('script.written_in_yaml', { friendly_name: 'Leaving' }),
  entity('automation.arrive', { id: '1700', friendly_name: 'Arrive' }),
];

const STEPS: Record<string, unknown> = {
  'script.goodnight': {
    sequence: [
      { action: 'script.movie' },
      { action: 'lock.lock', target: { entity_id: 'lock.front' } },
    ],
  },
  'script.movie': { sequence: [{ action: 'light.turn_off', target: { area_id: 'den' } }] },
  'automation.arrive': { actions: [{ device_id: 'abc', domain: 'lock', type: 'unlock' }] },
};

const client = {
  states: async () => STATES,
  steps: async (id: string) => {
    if (!(id in STEPS)) throw new Error('Not found');

    return STEPS[id];
  },
};

const reached = async (name: string, data: Record<string, unknown> = {}) => {
  const [domain = '', service = ''] = name.split('.');

  return (await guardedBy(client, { domain, service, data })).map((found) => found.name);
};

test('locks, alarms and garage doors are guarded, lights and blinds are not', async () => {
  expect(await reached('lock.unlock', { entity_id: 'lock.front' })).toEqual(['Front door']);
  expect(await reached('lock.lock', { entity_id: 'lock.front' })).toEqual(['Front door']);
  expect(
    await reached('alarm_control_panel.alarm_disarm', { entity_id: 'alarm_control_panel.house' }),
  ).toEqual(['House alarm']);
  expect(await reached('cover.open_cover', { entity_id: 'cover.garage' })).toEqual(['Garage']);
  expect(await reached('cover.open_cover', { entity_id: 'cover.blinds' })).toEqual([]);
  expect(await reached('homeassistant.turn_off', { entity_id: 'light.downstairs' })).toEqual([]);
});

test('a moving garage door stops without a question', async () => {
  expect(await reached('cover.stop_cover', { entity_id: 'cover.garage' })).toEqual([]);
});

test('ids count however Home Assistant takes them', async () => {
  expect(await reached('lock.unlock', { entity_id: 'light.desk, LOCK.Front' })).toEqual([
    'Front door',
  ]);
  expect(await reached('zwave_js.set_lock_usercode', { entity_id: ['lock.back'] })).toEqual([
    'Back door',
  ]);
  expect(await reached('scene.apply', { entities: { 'lock.front': 'unlocked' } })).toEqual([
    'Front door',
  ]);
});

test('a whole area or everything counts for what the service can act on', async () => {
  expect(await reached('cover.close_cover', { area_id: 'den' })).toEqual(['Garage']);
  expect(await reached('lock.unlock', { entity_id: 'all' })).toEqual(['Back door', 'Front door']);
  expect(await reached('lock.unlock', { device_id: 'abc' })).toEqual(['Back door', 'Front door']);
  expect(await reached('homeassistant.toggle', { floor_id: 'first' })).toEqual([
    'House alarm',
    'Garage',
    'Back door',
    'Front door',
  ]);
  expect(await reached('light.turn_off', { area_id: 'den' })).toEqual([]);
});

test('every scene, script or automation in a place counts for what it reaches', async () => {
  expect(await reached('scene.turn_on', { area_id: 'hall' })).toEqual(['Front door']);
  expect(await reached('script.turn_on', { entity_id: 'all' })).toEqual(['Good night', 'Leaving']);
  expect(await reached('automation.trigger', { area_id: 'hall' })).toEqual(['Arrive']);
});

test('groups and scenes count for what is in them', async () => {
  expect(await reached('homeassistant.turn_on', { entity_id: 'group.locks' })).toEqual([
    'Back door',
    'Front door',
  ]);
  expect(await reached('scene.turn_on', { entity_id: 'scene.away' })).toEqual(['Front door']);
  expect(await reached('scene.turn_on', { entity_id: 'scene.movie' })).toEqual([]);
});

test('scripts and automations count for their steps, and always when those stay hidden', async () => {
  expect(await reached('script.goodnight')).toEqual(['Good night']);
  expect(await reached('script.turn_on', { entity_id: 'script.movie' })).toEqual([]);
  expect(await reached('automation.trigger', { entity_id: 'automation.arrive' })).toEqual([
    'Arrive',
  ]);
  expect(await reached('script.written_in_yaml')).toEqual(['Leaving']);
});

test("words handed to Home Assistant's own assistant can be anything", async () => {
  expect(await reached('conversation.process', { text: 'unlock the door' })).toHaveLength(1);
});
