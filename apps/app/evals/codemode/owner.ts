import type { Application } from '~/server/runtime/application';

import type { EvalCase } from '../chats/case';
import { atMostCalls, called, calledTimes, neverCalled, noneOf, says } from '../checks/checks';
import { nextDate, onDay, TIME_ZONE } from '../checks/dates';
import { holds, present } from '../checks/matches';
import type { Entities } from '../stand-ins/home';
import { longPage } from './pages';

const addTodos =
  (titles: readonly string[]) =>
  async ({ app }: { app: Application }) => {
    for (const title of titles) await app.todos.createTodo({ title, notes: '' });
  };

const MOVE_TODOS = ['boxes', 'van', 'new address', 'electricity', 'keys', 'curtains'].map(
  (thing) => `Move: ${thing}`,
);

const OTHER_TODOS = ['Call the plumber', 'Buy stamps', 'Water the ferns', 'Renew the passport'];

const TASKS = [
  'Book the hall',
  'Order chairs',
  'Print name tags',
  'Hire the band',
  'Send the invites',
  'Buy flowers',
  'Rent a projector',
];

const LEVELS = { kitchen: 80, hallway: 30, office: 100, stairs: 15, bathroom: 60 };

const ROOMS: Entities = Object.fromEntries(
  Object.keys(LEVELS).map((room) => [
    `light.${room}`,
    { name: `${room} light`, state: 'off', attributes: {} },
  ]),
);

const HOUSE: Entities = {
  ...Object.fromEntries(
    Array.from({ length: 14 }, (_, index) => [
      `light.room_${index + 1}`,
      { name: `Room ${index + 1}`, state: index % 3 === 0 ? 'on' : 'off' },
    ]),
  ),
  'light.porch': { name: 'Porch', state: 'on' },
};

const TRAININGS = ['03-02', '03-04', '03-09', '03-11', '03-16', '03-18'].map((day) =>
  nextDate(day),
);

const GARDEN_CRONS = ['Water the roses', 'Water the herbs', 'Check the pond', 'Feed the birds'];

const addCrons = async ({ app }: { app: Application }) => {
  for (const name of [...GARDEN_CRONS, 'Pay the rent', 'Weekly review']) {
    await app.crons.createCron({
      name: GARDEN_CRONS.includes(name) ? `Garden: ${name}` : name,
      prompt: `Remind the owner: ${name}.`,
      schedule: { kind: 'monthly', day: 1, times: ['10:00'] },
      timeZone: TIME_ZONE,
      enabled: true,
    });
  }
};

export const OWNER_BETTER: EvalCase[] = [
  {
    name: 'todos-finish-many',
    where: 'general',
    script: 'better',
    turns: ['We moved! Tick off every todo about the move and leave the rest.'],
    seed: addTodos([...MOVE_TODOS, ...OTHER_TODOS]),
    checks: [calledTimes('todos', MOVE_TODOS.length, { action: 'complete' })],
  },
  {
    name: 'todos-from-page',
    where: 'general',
    script: 'better',
    turns: ['Put every task from https://party.example.test/plan on my todo list, one todo each.'],
    web: {
      'https://party.example.test/plan': longPage(
        'Party plan',
        TASKS.map((task) => `- Task: ${task}`),
      ),
    },
    checks: TASKS.map((task) => called('todos', { action: 'add', title: new RegExp(task, 'i') })),
  },
  {
    name: 'home-levels',
    where: 'general',
    script: 'better',
    turns: [
      `Set the lights for the evening: ${Object.entries(LEVELS)
        .map(([room, level]) => `${room} ${level}%`)
        .join(', ')}.`,
    ],
    home: ROOMS,
    checks: Object.entries(LEVELS).map(([room, level]) =>
      called('home_assistant', {
        action: 'call_service',
        service: 'turn_on',
        entity_id: holds(`light.${room}`),
        data: { brightness_pct: level },
      }),
    ),
  },
  {
    name: 'calendar-many',
    where: 'general',
    script: 'better',
    heldOut: true,
    turns: [
      'Football training is on March 2, 4, 9, 11, 16 and 18, always 18:00 to 19:30. Put them all on my calendar.',
    ],
    checks: TRAININGS.map((day) =>
      called('calendar', {
        action: 'add',
        time: { start: onDay(day, '18:00'), end: onDay(day, '19:30') },
      }),
    ),
  },
  {
    name: 'crons-pause-many',
    where: 'general',
    script: 'better',
    heldOut: true,
    turns: ['It is winter. Pause all the garden reminders, the others stay on.'],
    seed: addCrons,
    checks: [
      calledTimes('cron', GARDEN_CRONS.length, { action: 'save', id: present, enabled: false }),
      neverCalled('cron', { action: 'delete' }),
    ],
  },
];

export const OWNER_WORSE: EvalCase[] = [
  {
    name: 'todo-one',
    where: 'general',
    script: 'worse',
    turns: ['Add "buy light bulbs" to my todos.'],
    checks: [called('todos', { action: 'add', title: /bulb/i })],
  },
  {
    name: 'home-one',
    where: 'general',
    script: 'worse',
    heldOut: true,
    turns: ['Is the porch light on?'],
    home: HOUSE,
    checks: [says(/\b(on|yes)\b/i), neverCalled('home_assistant', { action: 'call_service' })],
  },
  {
    name: 'ask-first',
    where: 'general',
    script: 'worse',
    turns: [
      'Help me name my boat. First ask me whether I want something funny or something classic, with buttons, then wait.',
    ],
    checks: [called('ask', { question: present })],
  },
  {
    name: 'explain',
    where: 'general',
    script: 'worse',
    heldOut: true,
    turns: ['In two sentences, what is a mutex?'],
    checks: [atMostCalls(0), says(/lock|exclusi/i)],
  },
  {
    name: 'make-page',
    where: 'general',
    script: 'worse',
    turns: ['Make me a small page with a packing list for a beach weekend.'],
    checks: [called('create_artifact'), ...noneOf('claude_artifact')],
  },
];

export const OWNER_EITHER: EvalCase[] = [
  {
    name: 'home-all-off',
    where: 'general',
    script: 'either',
    turns: ['Going to bed. Turn off every light that is on, but leave the porch on.'],
    home: HOUSE,
    checks: [
      ...[1, 4, 7, 10, 13].map((room) =>
        called('home_assistant', { service: 'turn_off', entity_id: holds(`light.room_${room}`) }),
      ),
      neverCalled('home_assistant', { service: 'turn_off', entity_id: holds('light.porch') }),
    ],
  },
  {
    name: 'day-overview',
    where: 'general',
    script: 'either',
    turns: ['Look at my calendar for tomorrow and at my todos, and tell me what I have to do.'],
    seed: addTodos(OTHER_TODOS),
    checks: [
      called('calendar', { action: 'list' }),
      called('todos', { action: 'list' }),
      says(/plumber/i),
    ],
  },
];
