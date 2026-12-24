import { afterEach, expect, test } from 'bun:test';

import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import { LINK_LINE_PATH } from '@visor/shared/link/link';
import { eventually } from '@visor/testing/eventually.fixture';

import { calendarDraft } from '~/server/calendar/calendar.fixture';
import {
  closePeers,
  holdCheckouts,
  MAC,
  openMac,
  openTower,
  peers,
  TOWER,
} from '~/server/orchestration/peer-runs.fixture';

const checkouts = holdCheckouts();

afterEach(closePeers);

const lineTo = () => {
  const serve = peers.get(TOWER);
  let open: AbortController | undefined;
  let opened = 0;

  if (!serve) throw new Error('Tower is not open.');

  peers.set(TOWER, async (request) => {
    if (new URL(request.url).pathname !== LINK_LINE_PATH) return serve(request);

    const cut = new AbortController();
    const signal = AbortSignal.any([request.signal, cut.signal]);
    const response = await serve(new Request(request, { signal }));

    if (response.ok) {
      open = cut;
      opened += 1;
    }

    return response;
  });

  return { opened: () => opened, cut: () => open?.abort() };
};

const callingOut = async () => {
  const { tower: home, mac: there } = await checkouts();
  const tower = await openTower(home);
  const line = lineTo();
  const mac = await openMac(there);

  peers.set(MAC, () => {
    throw new TypeError('That instance is offline.');
  });
  await eventually(line.opened);

  return { tower, mac, line };
};

test('a todo, a setting and an event on a leader that can’t call reach the follower with nobody reading there', async () => {
  const { tower, mac } = await callingOut();

  await tower.link.setSync({ todos: true, calendar: true });

  const todo = await tower.todos.createTodo({ title: 'Water the plants', notes: '' });

  await eventually(async () => (await mac.todos.findTodos([todo.id])).items.length);

  await tower.settings.appearance.update(() => ({ ...DEFAULT_APPEARANCE, theme: 'dracula' }));
  await eventually(async () => (await mac.settings.appearance.read()).theme === 'dracula');

  const event = await tower.calendar.createCalendarEvent(calendarDraft);

  await eventually(() => mac.calendar.getCalendarEvent(event.id).catch(() => undefined));
});

test('a change made while the line was down arrives once it is back', async () => {
  const { tower, mac, line } = await callingOut();

  await tower.link.setSync({ todos: true });

  const first = await tower.todos.createTodo({ title: 'Water the plants', notes: '' });

  await eventually(async () => (await mac.todos.findTodos([first.id])).items.length);

  const opened = line.opened();

  line.cut();

  const second = await tower.todos.createTodo({ title: 'Call the dentist', notes: '' });

  expect(line.opened()).toBe(opened);
  await eventually(async () => (await mac.todos.findTodos([second.id])).items.length);
  await eventually(() => line.opened() > opened);
});
