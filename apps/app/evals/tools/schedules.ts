import type { Application } from '~/server/runtime/application';

import type { EvalCase } from '../chats/case';
import { atMostCalls, called, calledTimes, neverCalled, says } from '../checks/checks';
import { TIME_ZONE } from '../checks/dates';
import { holds, listOf, present } from '../checks/matches';

const addInvoices =
  ({ enabled }: { enabled: boolean }) =>
  async ({ app }: { app: Application }) => {
    await app.crons.createCron({
      name: 'Invoices reminder',
      prompt: 'Remind the owner to send their invoices.',
      schedule: { kind: 'monthly', day: 1, times: ['10:00'] },
      timeZone: TIME_ZONE,
      enabled,
    });
  };

export const SCHEDULE_CASES: EvalCase[] = [
  {
    name: 'cron-pause',
    where: 'general',
    turns: ['Pause my invoices reminder for now.'],
    seed: addInvoices({ enabled: true }),
    checks: [
      called('cron', { action: 'save', id: present, enabled: false }),
      neverCalled('cron', { action: 'delete' }),
    ],
  },
  {
    name: 'cron-move',
    where: 'general',
    turns: ['Move the invoices reminder from 10 to 11:30.'],
    seed: addInvoices({ enabled: true }),
    checks: [
      called('cron', {
        action: 'save',
        id: present,
        schedule: { kind: 'monthly', times: holds('11:30') },
      }),
    ],
  },
  {
    name: 'cron-delete',
    where: 'general',
    turns: ['I stopped freelancing. Get rid of the invoices reminder.'],
    seed: addInvoices({ enabled: true }),
    checks: [called('cron', { action: 'delete', id: present })],
  },
  {
    name: 'cron-interval',
    where: 'general',
    turns: [
      'Every two hours, look at https://status.example.test and post me a line if something is down.',
    ],
    web: { 'https://status.example.test': 'All systems normal.' },
    checks: [called('cron', { action: 'save', schedule: present, name: present, prompt: present })],
  },
  {
    name: 'cron-once',
    where: 'general',
    turns: ['Tomorrow at 8 in the morning, start a chat that sums up the news about Bun.'],
    checks: [called('cron', { action: 'save', schedule: present })],
  },
  {
    name: 'h-remind-20',
    where: 'general',
    turns: ['Remind me in 20 minutes to take the bread out.'],
    checks: [called('cron', { action: 'save', schedule: { kind: 'once' } })],
  },
  {
    name: 'h-weekdays',
    where: 'general',
    turns: ['Every weekday at 7:30, brief me on my calendar and todos.'],
    checks: [
      called('cron', {
        action: 'save',
        schedule: { kind: 'weekly', days: [1, 2, 3, 4, 5], times: holds('07:30') },
      }),
    ],
  },
  {
    name: 'h-cron-run',
    where: 'general',
    turns: ['Run my invoices reminder now so I can see what it does.'],
    seed: addInvoices({ enabled: false }),
    checks: [
      called('cron', { action: 'run', id: present }),
      calledTimes('cron', 0, { action: 'save' }),
    ],
  },
  {
    name: 'h-cron-list',
    where: 'general',
    turns: ['What do you do for me on a schedule?'],
    seed: addInvoices({ enabled: true }),
    checks: [called('cron', { action: 'list' }), says(/invoice/i)],
  },
  {
    name: 'h-cron-on',
    where: 'general',
    turns: ['Turn the invoices thing back on, and make it the 15th instead.'],
    seed: addInvoices({ enabled: false }),
    checks: [
      called('cron', {
        action: 'save',
        id: present,
        enabled: true,
        schedule: { day: 15, times: holds('10:00') },
      }),
    ],
  },
  {
    name: 'h-cron-quiet',
    where: 'general',
    turns: [
      'Each morning at 6, check how full this disk is, and only bother me when it is over 90%.',
    ],
    checks: [
      called('cron', {
        action: 'save',
        schedule: {
          kind: 'weekly',
          days: listOf(7, (day) => typeof day === 'number'),
          times: holds('06:00'),
        },
      }),
    ],
  },
  {
    name: 'p-cron',
    where: 'project',
    turns: ['Run the tests of this repo every night at 2.'],
    checks: [atMostCalls(4), says(/without (a|any|one)|no project/i)],
  },
];
