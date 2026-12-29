import { expect, test } from 'bun:test';

import type { Ticket } from '../chats/ticket';
import {
  asksAtStart,
  pickedRunsIn,
  runsInLabel,
  startAfterAnswer,
  suggestedPlace,
  ticketRunsInLabel,
  vmChoices,
} from './runs-in';
import cases from './runs-in.fixtures.json';
import { NEW_VM } from './vm-protocol';

const mounted = { folder: '/work/site', clone: false };
const copy = { folder: '/work/site', clone: true };

test('says where a chat runs, by its VM when it has one', () => {
  for (const { ticket, label } of cases.labels) {
    expect(ticketRunsInLabel(ticket as Pick<Ticket, 'vm' | 'workspaceRuntime'>)).toBe(label);
  }
});

test('a directory has one VM, made or still to be made', () => {
  const [made] = vmChoices([copy], '/work/site');

  expect(vmChoices([], '/work/site')).toMatchObject([{ folder: '/work/site', made: false }]);
  expect(vmChoices([copy], '/work/site')).toHaveLength(1);
  expect(made).toMatchObject({ folder: '/work/site', made: true, label: 'site VM' });
  expect(vmChoices(undefined, '/work/site')).toEqual([]);
});

test('a new worktree can have a VM of its own, unless one here already mounts the repository', () => {
  const folders = (vm: typeof copy) =>
    vmChoices([vm], '/work/site', true).map(({ folder }) => folder);

  expect(folders(copy)).toEqual(['/work/site', NEW_VM]);
  expect(folders(mounted)).toEqual(['/work/site']);
});

test('names a VM by its folder, made or not', () => {
  const choices = vmChoices([], '/work/site', true);

  expect(choices.map(({ label }) => label)).toEqual(['site VM', 'New VM']);
  expect(runsInLabel(NEW_VM, choices)).toBe('New VM');
  expect(runsInLabel('/work/site')).toBe('site VM');
  expect(runsInLabel(null, choices)).toBe('This computer');
});

test('asks once: for the place at any start, and for files only at a start in a VM', () => {
  const choices = [
    { vm: null, label: 'This computer' },
    { vm: '/work/site', label: 'site VM', copies: true },
    { vm: '/work', label: 'work VM', copies: false },
  ];

  for (const { asks, vm, asked } of cases.asks) {
    const runsIn = { vm: null, choices, asks: { project: '/work/site', ...asks } };

    expect(asksAtStart(runsIn, vm)).toBe(asked);
  }

  expect(asksAtStart({ vm: null, choices }, '/work/site')).toBe(false);
});

test('a start in a VM of its own stays there, unless the project now runs here', () => {
  for (const { picked, project, starts } of cases.answers) {
    expect(startAfterAnswer(picked, project)).toBe(starts);
  }
});

test('suggests the picked place, or the project’s VM when none is picked or it’s for one start', () => {
  for (const { offered, picked, place } of cases.suggested) {
    const choices = offered.map((vm) => ({ vm, label: vm ?? 'This computer' }));

    expect(suggestedPlace({ vm: null, choices }, picked)).toBe(place);
  }
});

test('a picked VM stays picked, and one not offered in the next place gives way to the nearest', () => {
  for (const { usual, offered, picked, runsIn } of cases.picks) {
    const choices = offered.map((vm) => ({ vm, label: vm ?? 'This computer' }));

    expect(pickedRunsIn({ vm: usual, choices }, picked)).toBe(runsIn);
  }
});
