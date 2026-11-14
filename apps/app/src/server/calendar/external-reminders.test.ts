import { afterEach, expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';

import { CALENDAR_OWNER, calendarDraft, openCalendarFixture } from './calendar.fixture';
import { createExternalReminders, ExternalRemindersDoc } from './external-reminders';
import { createCalendarSources } from './sources';

const cleanups: (() => Promise<void>)[] = [];
const range = { start: '2026-03-08', end: '2026-03-09', timeZone: 'UTC' };

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const fixture = async () => {
  const opened = await openCalendarFixture();

  cleanups.push(opened.close);

  return opened;
};

test('a Visor event keeps its reminder through edits, revisioned like the rest', async () => {
  const { actions } = await fixture();
  const created = await actions.createCalendarEvent({ ...calendarDraft, reminder: '1h' });

  expect(created.reminder).toBe('1h');

  const edited = await actions.editCalendarEvent(created.id, {
    ...calendarDraft,
    reminder: 'none',
    revision: 0,
  });

  expect(edited).toMatchObject({ reminder: 'none', revision: 1 });
  await expect(
    actions.editCalendarEvent(created.id, { ...calendarDraft, revision: 0 }),
  ).rejects.toThrow('changed');

  const cleared = await actions.editCalendarEvent(created.id, { ...calendarDraft, revision: 1 });

  expect(cleared.reminder).toBeUndefined();
});

test('Home Assistant reminders are the owner’s, join the calendar read, and old ones go', async () => {
  const { harness, root, externalReminders } = await fixture();
  const id = 'calendar.family|haircut|2026-03-08T15:00:00.000Z';

  await externalReminders.set({ id, reminder: '30m', at: '2026-03-08T15:00:00.000Z' });
  await externalReminders.set({ id: 'calendar.family|old|1', reminder: '1h', at: '2026-02-20' });
  expect(await externalReminders.read()).toEqual({ [id]: '30m', 'calendar.family|old|1': '1h' });

  const sources = createCalendarSources({
    events: async () => [],
    home: {
      configured: async () => true,
      calendars: async () => [{ entity_id: 'calendar.family', name: 'Family' }],
      events: async () => [
        {
          summary: 'Haircut',
          uid: 'haircut',
          start: { dateTime: '2026-03-08T15:00:00Z' },
          end: { dateTime: '2026-03-08T15:45:00Z' },
        },
      ],
    },
    reminders: externalReminders.read,
    reminder: async () => '10m',
  });

  expect(await sources.read(range)).toMatchObject({
    home: [{ id, title: 'Haircut', reminder: '30m' }],
    reminder: '10m',
  });

  // Another owner neither sees nor changes them.
  const stranger = { ...CALENDAR_OWNER, id: 'someone-else' };

  expect(await externalReminders.read(stranger)).toEqual({});
  await expect(
    externalReminders.set({ id, reminder: 'none', at: '2026-03-08T15:00:00.000Z' }, stranger),
  ).rejects.toThrow('not found');
  await expect(
    createExternalReminders({
      harness: () => harness,
      root: () => root,
      context: BACKGROUND_CONTEXT,
    }).set({ id, reminder: 'none', at: '2026-03-08' }),
  ).rejects.toThrow('Sign in');

  // Setting one drops reminders for events more than a few days gone; null goes back to default.
  await externalReminders.set({ id, reminder: null, at: '2026-03-08T15:00:00.000Z' });
  expect(await externalReminders.read()).toEqual({});
  expect(
    (await harness.snapshot(ExternalRemindersDoc, root.id, BACKGROUND_CONTEXT))?.reminders,
  ).toEqual({});
});
