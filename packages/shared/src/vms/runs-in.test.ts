import { expect, test } from 'bun:test';

import { newChatRunsIn, runsInLabel, ticketRunsInLabel, vmChoices, vmsHolding } from './runs-in';
import { NEW_VM } from './vm-protocol';

const site = { path: '/work/site', vm: '/work/site' };
const mounted = { folder: '/work/site', clone: false };
const copy = { folder: '/work/site', clone: true };
const nothing = { picked: undefined };

const worktree = (path: string) => ({
  project: site,
  place: { kind: 'existing' as const, worktree: { path, branch: 'portal' } },
});

const inFolder = { project: site, place: { kind: 'folder' as const } };
const inNewWorktree = { project: site, place: { kind: 'worktree' as const } };

test("a chat runs in its project's VM only where that VM holds the folder", () => {
  const nested = worktree('/work/site/.worktrees/portal');
  const beside = worktree('/work/site.worktrees/portal');

  expect(newChatRunsIn({ ...inFolder, ...nothing, vms: [mounted] }).vm).toBe('/work/site');
  expect(newChatRunsIn({ ...nested, ...nothing, vms: [mounted] }).vm).toBe('/work/site');
  expect(newChatRunsIn({ ...nested, ...nothing, vms: undefined })).toMatchObject({
    vm: '/work/site',
    request: '/work/site',
  });
  expect(newChatRunsIn({ ...nested, ...nothing, vms: [copy] }).vm).toBeNull();
  expect(newChatRunsIn({ ...beside, ...nothing, vms: [mounted] })).toMatchObject({
    vm: null,
    request: null,
  });
});

test('a worktree with a VM of its own runs in that one', () => {
  const portal = '/work/site.worktrees/portal';
  const vms = [copy, { folder: portal, clone: true }];

  expect(newChatRunsIn({ ...worktree(portal), ...nothing, vms })).toMatchObject({
    vm: portal,
    request: portal,
    setupKey: portal,
  });
});

test('a chosen directory takes the VM of the project saved there, or its own', () => {
  const portal = '/work/site.worktrees/portal';

  const chosen = (path: string, vms: (typeof copy)[]) =>
    newChatRunsIn({
      ...nothing,
      place: { kind: 'chosen', path, label: path },
      projects: [site],
      vms,
    });

  expect(chosen('/work/site', []).vm).toBe('/work/site');
  expect(chosen(portal, [copy, { folder: portal, clone: true }])).toMatchObject({
    vm: portal,
    request: portal,
    choices: [{ folder: portal, label: 'portal VM' }],
  });
  expect(chosen(portal, [copy])).toMatchObject({ vm: null, choices: [{ label: 'New VM' }] });
  expect(newChatRunsIn({ ...nothing, place: { kind: 'folder' }, vms: [] }).choices).toEqual([]);
});

test("a project's VM that is gone gives way to this computer", () => {
  const project = { path: '/work/site', vm: '/work' };

  expect(newChatRunsIn({ ...inFolder, project, ...nothing, vms: [] })).toMatchObject({
    vm: null,
    request: null,
  });
});

test("a project's VM still to be made is the new one, for a new worktree too", () => {
  const runsIn = newChatRunsIn({ ...inNewWorktree, ...nothing, vms: [] });

  expect(runsIn).toMatchObject({ vm: NEW_VM, request: NEW_VM });
  expect(runsIn.choices.map(({ folder }) => folder)).toEqual([NEW_VM]);
  expect(newChatRunsIn({ ...inFolder, ...nothing, vms: [] })).toMatchObject({
    vm: '/work/site',
    request: undefined,
    choices: [{ label: 'New VM' }],
  });
});

test('names the VM in use while the VMs are not known', () => {
  expect(newChatRunsIn({ ...inFolder, ...nothing, vms: undefined }).choices).toMatchObject([
    { folder: '/work/site', label: 'site VM' },
  ]);
  expect(newChatRunsIn({ ...inNewWorktree, vms: undefined, picked: NEW_VM }).choices).toMatchObject(
    [{ folder: NEW_VM, label: 'New VM' }],
  );
});

test('a chat in no directory runs on this computer, whatever was picked before', () => {
  const place = { kind: 'folder' as const };

  expect(newChatRunsIn({ place, vms: undefined, picked: '/work/site' }).vm).toBeNull();
});

test('says where a chat runs, by its VM when it has one', () => {
  expect(ticketRunsInLabel({ vm: '/work/site', workspaceRuntime: 'vm' })).toBe('site VM');
  expect(ticketRunsInLabel({ workspaceRuntime: 'vm' })).toBe('VM');
  expect(ticketRunsInLabel({})).toBe('This computer');
});

test('leaves the choice to the server until one is picked', () => {
  const asked = (picked: string | null | undefined) =>
    newChatRunsIn({ ...inFolder, vms: [copy], picked }).request;

  expect(asked(undefined)).toBeUndefined();
  expect(asked(null)).toBeNull();
  expect(asked('/work/site')).toBe('/work/site');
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

test('a picked VM that is not offered in the next place becomes a new one there', () => {
  const picked = '/work/site.worktrees/portal';

  expect(newChatRunsIn({ ...inNewWorktree, vms: [copy], picked }).vm).toBe(NEW_VM);
  expect(newChatRunsIn({ ...inFolder, vms: [copy], picked: NEW_VM }).vm).toBe('/work/site');
  expect(newChatRunsIn({ ...inNewWorktree, vms: undefined, picked: NEW_VM }).vm).toBe(NEW_VM);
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
