import { expect, it } from 'bun:test';

import { defaultHeartbeat } from '@visor/shared/crons/heartbeat';
import type { HeartbeatBeat } from '@visor/shared/crons/heartbeat';

import { beatsSaid, heartbeatStatus, watchSaid } from './status';

const NOW = new Date('2026-11-16T14:30:00-05:00');

const at = (day: number, hour: number) =>
  new Date(`2026-11-${day}T${String(hour).padStart(2, '0')}:00:00-05:00`).toISOString();

const settings = { ...defaultHeartbeat('America/New_York'), enabled: true };

const sent: HeartbeatBeat = { at: at(16, 14), outcome: 'sent' };

it('says when the next check runs and how the last one went, by the day in its zone', () => {
  expect(heartbeatStatus({ settings, nextAt: at(16, 15), beats: [sent] }, NOW)).toBe(
    'Next check today at 15:00 · Last check today at 14:00: sent a message',
  );
  expect(heartbeatStatus({ settings, nextAt: at(17, 9), beats: [] }, NOW)).toBe(
    'Next check tomorrow at 09:00',
  );
  expect(heartbeatStatus({ settings, beats: [] }, NOW)).toBe('On');
});

it('keeps the last check once it is off, and says when it is on but never checks', () => {
  const off = { ...settings, enabled: false };

  expect(heartbeatStatus({ settings: off, beats: [sent] }, NOW)).toBe(
    'Last check today at 14:00: sent a message',
  );
  expect(heartbeatStatus({ settings: off, beats: [] }, NOW)).toBe('Off');
  expect(heartbeatStatus({ settings: { ...settings, days: [] }, beats: [sent] }, NOW)).toBe(
    'On, but it never checks without hours or days',
  );
  expect(heartbeatStatus({ settings: { ...settings, windows: [] }, beats: [] }, NOW)).toBe(
    'On, but it never checks without hours or days',
  );
});

it('says how long it watches, when it is back, and when it never is', () => {
  const morning = Date.parse(at(16, 10));

  expect(watchSaid(settings, NOW.getTime())).toBe('On watch until 9 PM.');
  expect(watchSaid(settings, Date.parse(at(16, 12)))).toBe('Back on watch at 1 PM.');
  expect(watchSaid(settings, Date.parse(at(16, 22)))).toBe('Back on watch tomorrow at 9 AM.');
  expect(watchSaid({ ...settings, days: [5] }, morning)).toBe('Back on watch Friday at 9 AM.');
  expect(watchSaid({ ...settings, windows: [] }, morning)).toBe('On watch once you pick hours.');
  expect(watchSaid({ ...settings, enabled: false }, morning)).toBe('Not on watch.');
});

it('says each beat in its zone, as the status does', () => {
  const zone = settings.timeZone;

  expect(beatsSaid([sent, { at: at(14, 9), outcome: 'quiet' }], NOW, zone)).toEqual([
    { ...sent, when: 'Today at 14:00' },
    { at: at(14, 9), outcome: 'quiet', when: 'On Nov 14 at 09:00' },
  ]);
});

it('tomorrow is the next day, also when the clocks change', () => {
  const springForwardEve = Date.parse('2026-03-07T23:30:00-05:00');

  expect(watchSaid({ ...settings, days: [0] }, springForwardEve)).toBe(
    'Back on watch tomorrow at 9 AM.',
  );
  expect(watchSaid({ ...settings, days: [1] }, springForwardEve)).toBe(
    'Back on watch Monday at 9 AM.',
  );
});
