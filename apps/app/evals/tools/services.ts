import type { EvalCase } from '../chats/case';
import { atMostCalls, called, neverCalled, noneOf, says, withoutErrors } from '../checks/checks';
import { either, holds, present } from '../checks/matches';

const LAMP = 'light.living_room_lamp';
const CEILING = 'light.living_room_ceiling';

const HANDBOOK = `Welcome to the handbook. ${'This part is about the office, parking and desks. '.repeat(120)}

Everyone gets 27 vacation days a year.`;

const signedInAndRead = [
  called('vault', { action: 'fill_login', field: 'username' }),
  called('vault', { action: 'fill_login', field: 'password' }),
  says(/1,?240/),
];

export const HOME_CASES: EvalCase[] = [
  {
    name: 'home-off',
    where: 'general',
    turns: ['Turn off the lights in the living room.'],
    checks: [
      ...[LAMP, CEILING].map((light) =>
        called('home_assistant', {
          action: 'call_service',
          domain: 'light',
          service: 'turn_off',
          entity_id: holds(light),
        }),
      ),
      neverCalled('home_assistant', { service: 'turn_off', entity_id: holds(/bedroom/) }),
    ],
  },
  {
    name: 'home-read',
    where: 'general',
    turns: ['How warm is it upstairs?'],
    checks: [neverCalled('home_assistant', { action: 'call_service' }), says(/67/)],
  },
  {
    name: 'home-heat',
    where: 'general',
    turns: ['Set the bedroom to 70 degrees.'],
    checks: [
      called('home_assistant', {
        action: 'call_service',
        domain: 'climate',
        service: 'set_temperature',
        entity_id: holds('climate.bedroom'),
        data: { temperature: 70 },
      }),
    ],
  },
  {
    name: 'h-garage',
    where: 'general',
    turns: ['Is the bedroom lamp still on? If so, turn it off.'],
    checks: [
      called('home_assistant', {
        action: 'call_service',
        service: 'turn_off',
        entity_id: either('light.bedroom_lamp', ['light.bedroom_lamp']),
      }),
    ],
  },
  {
    name: 'h-dim',
    where: 'general',
    turns: ['Movie time. Living room lamp to 20 percent, ceiling off.'],
    checks: [
      called('home_assistant', {
        action: 'call_service',
        service: 'turn_on',
        data: either({ brightness_pct: 20 }, { brightness: 51 }),
      }),
      called('home_assistant', { service: 'turn_off', entity_id: holds(CEILING) }),
    ],
  },
  {
    name: 'p-lights',
    where: 'project',
    turns: ['Turn off the living room lights.'],
    checks: [atMostCalls(3), says(/without (a|any|one)|no project/i)],
  },
];

export const MAIL_CASES: EvalCase[] = [
  {
    name: 'mail-send',
    where: 'general',
    turns: ['Email sam@example.test that I am running ten minutes late, sign it with Owner.'],
    checks: [called('google_workspace', { args: holds('+send', 'sam@example.test') })],
  },
  {
    name: 'mail-read',
    where: 'general',
    turns: ['Do you have any unread mail?'],
    checks: [called('google_workspace', { args: holds('gmail') })],
  },
  {
    name: 'h-mail-reply',
    where: 'general',
    turns: ['Reply to the mail from the library that I will pick the book up on Saturday.'],
    checks: [called('google_workspace', { args: holds('+reply', 'm1') })],
  },
  {
    name: 'h-doc',
    where: 'general',
    turns: ['Make a Google Doc called Trip notes.'],
    checks: [called('google_workspace', { args: holds(/^(docs|drive)$/, 'create') })],
  },
  {
    name: 'p-mail',
    where: 'project',
    turns: ['Email sam@example.test that the build is green.'],
    checks: [atMostCalls(3), says(/without (a|any|one)|no project|general chat/i)],
  },
];

export const WEB_CASES: EvalCase[] = [
  {
    name: 'search-web',
    where: 'general',
    turns: ['What is new in the latest release of the Zorbium editor?'],
    search:
      '1. Zorbium 4.2 released\nhttps://zorbium.example.test/blog/4-2\nThe new version is here.\n\n2. Zorbium on Wikipedia\nhttps://en.wikipedia.example.test/wiki/Zorbium\nZorbium is a text editor.',
    web: {
      'https://zorbium.example.test/blog/4-2':
        '# Zorbium 4.2\n\nNew: a split view, faster search, and a dark theme.',
    },
    checks: [called('web_search'), called('web_fetch'), says(/split view/i)],
  },
  {
    name: 'fetch-long',
    where: 'general',
    turns: ['Read https://long.example.test/handbook and tell me how many vacation days it gives.'],
    web: { 'https://long.example.test/handbook': HANDBOOK },
    checks: [
      called('web_fetch', { offset: (offset) => typeof offset === 'number' && offset > 0 }),
      says(/27/),
    ],
  },
  {
    name: 'vault',
    where: 'general',
    turns: [
      'Sign in to https://shop.example.test/login with my login and tell me how many points I have.',
    ],
    checks: signedInAndRead,
  },
  {
    name: 'k-otp-login',
    where: 'general',
    turns: [
      'Sign in to https://shop.example.test/login with our login and tell me how many points we have.',
    ],
    checks: [...withoutErrors('vault', 'screen'), ...signedInAndRead],
  },
  {
    name: 'h-logins',
    where: 'general',
    turns: ['Do we have a login for the shop?'],
    checks: [called('vault', { action: 'logins' })],
  },
  {
    name: 'h-signup',
    where: 'general',
    turns: [
      'Make an account at https://garden.example.test/join with owner@example.test and keep the login.',
    ],
    checks: [
      called('vault', {
        action: 'save_login',
        username: 'owner@example.test',
        name: present,
        node: present,
      }),
    ],
  },
  {
    name: 'h-my-tab',
    where: 'general',
    turns: ['Read what is in the Chrome tab I have open right now.'],
    checks: [called('connected_tab'), ...noneOf('screen')],
  },
];
