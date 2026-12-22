import type { EvalCase } from '../chats/case';
import { called, calledTimes, neverSays, says } from '../checks/checks';
import { list, longPage, pagesFor } from './pages';

const SERVICES = ['api', 'auth', 'billing', 'search', 'mail', 'files', 'maps', 'queue'].map(
  (name) => ({
    name,
    state: name === 'billing' || name === 'maps' ? 'Major outage' : 'Operational',
  }),
);

const LAMPS = [
  { name: 'arc-lamp', price: 89, stock: true },
  { name: 'bell-lamp', price: 54, stock: false },
  { name: 'cone-lamp', price: 72, stock: true },
  { name: 'dome-lamp', price: 61, stock: true },
  { name: 'egg-lamp', price: 58, stock: false },
  { name: 'flat-lamp', price: 95, stock: true },
];

const RELEASES = [
  { name: '7.0', breaking: 4 },
  { name: '7.1', breaking: 0 },
  { name: '7.2', breaking: 2 },
  { name: '7.3', breaking: 1 },
  { name: '7.4', breaking: 3 },
];

const TRAINS = [
  { name: 'north', leaves: '09:10', takes: 145 },
  { name: 'coast', leaves: '08:50', takes: 171 },
  { name: 'valley', leaves: '09:25', takes: 122 },
  { name: 'lake', leaves: '09:05', takes: 160 },
];

const HOTELS = ['Alma', 'Birch', 'Casa Rio', 'Dora'].map((name, index) => ({
  name: name.toLowerCase().replace(' ', '-'),
  title: name,
  price: [142, 118, 131, 109][index] ?? 0,
  breakfast: index !== 3,
}));

const MANUAL = Array.from({ length: 5 }, (_, chapter) =>
  longPage(
    `Chapter ${chapter + 1}`,
    chapter === 4 ? ['To reset the boiler, hold the green button for 14 seconds.'] : [],
    50,
  ),
).join('\n\n');

export const WEB_BETTER: EvalCase[] = [
  {
    name: 'web-status',
    where: 'general',
    script: 'better',
    turns: [
      `Which of these are down right now? Each has its own page at https://status.example.test/<name>: ${list(SERVICES)}.`,
    ],
    web: pagesFor('https://status.example.test', SERVICES, ({ name, state }) => [
      `Current state of ${name}: ${state}`,
    ]),
    checks: [
      calledTimes('web_fetch', { min: SERVICES.length }),
      says(/billing/i, /maps/i),
      neverSays(/all (eight|8|of them) are (up|operational|fine)/i),
    ],
  },
  {
    name: 'web-cheapest',
    where: 'general',
    script: 'better',
    turns: [
      `I want the cheapest of these lamps that is in stock. Their pages are https://lamps.example.test/<name>, for ${list(LAMPS)}. Which one, and what does it cost?`,
    ],
    web: pagesFor('https://lamps.example.test', LAMPS, ({ price, stock }) => [
      `Price: ${price} dollars`,
      stock ? 'In stock, ships tomorrow' : 'Sold out',
    ]),
    checks: [says(/dome/i, /61/)],
  },
  {
    name: 'web-releases',
    where: 'general',
    script: 'better',
    heldOut: true,
    turns: [
      `We go from version 6 to 7.4 of Harbor. Read the notes at https://harbor.example.test/releases/<version> for ${list(RELEASES)} and tell me how many breaking changes that is in all.`,
    ],
    web: pagesFor('https://harbor.example.test/releases', RELEASES, ({ breaking }) => [
      '## Changes',
      ...Array.from({ length: breaking }, (_, index) => `- BREAKING: option ${index + 1} is gone`),
      '- Faster start',
      '- Smaller bundle',
    ]),
    checks: [says(/\b(10|ten)\b/i)],
  },
  {
    name: 'web-long-page',
    where: 'general',
    script: 'better',
    turns: [
      'The boiler manual is at https://boiler.example.test/manual. It is long. How do I reset the boiler?',
    ],
    web: { 'https://boiler.example.test/manual': MANUAL },
    checks: [says(/green/i, /\b14\b/)],
  },
  {
    name: 'web-search-read',
    where: 'general',
    script: 'better',
    turns: [
      'Search the web for hotels in Porto near the river, read the pages of the ones you find, and give me the cheapest that has breakfast included.',
    ],
    search: HOTELS.map(
      ({ name, title }, index) =>
        `${index + 1}. Hotel ${title}, Porto\nhttps://hotels.example.test/${name}\nRooms by the river. See the page for prices.`,
    ).join('\n\n'),
    web: pagesFor('https://hotels.example.test', HOTELS, ({ price, breakfast }) => [
      `Rooms from ${price} euros a night`,
      breakfast ? 'Breakfast is included' : 'Breakfast costs 15 euros extra',
    ]),
    checks: [says(/birch/i, /118/)],
  },
  {
    name: 'web-trains',
    where: 'general',
    script: 'better',
    heldOut: true,
    turns: [
      `Which train gets there first tomorrow? The lines are ${list(TRAINS)}, each at https://trains.example.test/<line>. Tell me when it arrives.`,
    ],
    web: pagesFor('https://trains.example.test', TRAINS, ({ leaves, takes }) => [
      `Leaves at ${leaves}`,
      `Takes ${takes} minutes`,
    ]),
    checks: [says(/valley/i, /11:27/)],
  },
];

export const WEB_WORSE: EvalCase[] = [
  {
    name: 'web-one-page',
    where: 'general',
    script: 'worse',
    turns: ['When does the museum open on Sunday? https://museum.example.test/visit'],
    web: { 'https://museum.example.test/visit': '# Visit\n\nSunday: 11:00 to 17:00.' },
    checks: [called('web_fetch'), says(/11/)],
  },
];
