import { expect, test } from 'bun:test';

import { pickedRunsIn, runsInLabel, ticketRunsInLabel, vmChoices, vmsHolding } from './runs-in';
import { NEW_VM } from './vm-protocol';

const mounted = { folder: '/work/site', clone: false };
const copy = { folder: '/work/site', clone: true };

test('says where a chat runs, by its VM when it has one', () => {
  expect(ticketRunsInLabel({ vm: '/work/site', workspaceRuntime: 'vm' })).toBe('site VM');
  expect(ticketRunsInLabel({ workspaceRuntime: 'vm' })).toBe('VM');
  expect(ticketRunsInLabel({})).toBe('This computer');
});

test('a directory without a VM can have a new one, and one with a VM can not', () => {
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

test('names a VM by its folder, and one still to be made as new', () => {
  const choices = vmChoices([], '/work/site');

  expect(runsInLabel('/work/site')).toBe('site VM');
  expect(runsInLabel('/work/site', choices)).toBe('New VM');
  expect(runsInLabel(null, choices)).toBe('This computer');
});

test("offers the VMs that hold the folder, and never another VM's clone", () => {
  const vms = [
    { folder: '/work', clone: false },
    { folder: '/work/site', clone: true },
    { folder: '/work/other', clone: false },
  ];

  expect(vmsHolding(vms, '/work/site')).toEqual([{ folder: '/work', clone: false }]);
  expect(vmsHolding(vms, undefined)).toEqual([]);
});

test('a picked VM stays picked, and one not offered in the next place gives way to the nearest', () => {
  const here = { vm: null, label: 'This computer' };
  const site = { vm: '/work/site', label: 'site VM' };
  const fresh = { vm: NEW_VM, label: 'New VM' };
  const answer = { vm: '/work/site', choices: [here, site, fresh] };

  expect(pickedRunsIn(answer, undefined)).toBe('/work/site');
  expect(pickedRunsIn(answer, null)).toBeNull();
  expect(pickedRunsIn(answer, NEW_VM)).toBe(NEW_VM);
  expect(pickedRunsIn({ vm: null, choices: [here, site] }, NEW_VM)).toBe('/work/site');
  expect(pickedRunsIn({ vm: null, choices: [here, fresh] }, '/work/portal')).toBe(NEW_VM);
  expect(pickedRunsIn({ vm: null, choices: [] }, '/work/site')).toBeNull();
});
