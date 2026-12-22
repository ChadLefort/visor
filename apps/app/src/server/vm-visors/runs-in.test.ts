import { expect, it } from 'bun:test';

import { inVm } from '@visor/shared/vms/in-vm';
import { pickedRunsIn } from '@visor/shared/vms/runs-in';
import { NEW_VM } from '@visor/shared/vms/vm-protocol';
import type { Vm } from '@visor/shared/vms/vm-protocol';

import { createRunsIn } from './runs-in';

const SITE = '/work/site';
const PORTAL = '/work/site.worktrees/portal';
const NESTED = '/work/site/.worktrees/portal';

const vmAt = (folder: string, clone: boolean): Vm => ({
  name: 'devvm-fixture',
  folder,
  running: true,
  clone,
  network: 'allowlist',
  image: 'base',
  desktop: false,
});

const mounted = vmAt(SITE, false);
const copy = vmAt(SITE, true);
const ownVm = vmAt(PORTAL, true);

const runsIn = (vms: Vm[] | undefined, project: { path: string; vm?: string } | undefined) =>
  createRunsIn({
    projects: async () => (project ? [project] : []),
    vms: async () => {
      if (!vms) throw new Error('devvm isn’t installed.');

      return vms;
    },
    vmHolding: async (directory) => (directory.startsWith(SITE) ? SITE : undefined),
  });

const saved = { path: SITE, vm: SITE };
const inFolder = { folder: SITE, mode: 'folder' as const };
const inNewWorktree = { folder: SITE, mode: 'worktree' as const };
const inWorktree = (worktree: string) => ({ ...inNewWorktree, worktree });

it('runs a chat in its project’s VM only where that VM holds the folder', async () => {
  const vmFor = async (vms: Vm[] | undefined, worktree: string) =>
    (await runsIn(vms, saved).read(inWorktree(worktree))).vm;

  expect((await runsIn([mounted], saved).read(inFolder)).vm).toBe(SITE);
  expect(await vmFor([mounted], NESTED)).toBe(SITE);
  expect(await vmFor(undefined, NESTED)).toBe(SITE);
  expect(await vmFor([copy], NESTED)).toBeNull();
  expect(await vmFor([mounted], PORTAL)).toBeNull();
});

it('runs a worktree with a VM of its own in that one, in a saved project or not', async () => {
  const vms = [copy, ownVm];

  for (const project of [saved, { path: SITE }, undefined]) {
    expect(await runsIn(vms, project).usual(inWorktree(PORTAL))).toBe(PORTAL);
  }
});

it('offers this computer first, the VMs with the folder, and a new one where it can be made', async () => {
  const labels = async (vms: Vm[], place: Parameters<ReturnType<typeof runsIn>['read']>[0]) =>
    (await runsIn(vms, saved).read(place)).choices.map(({ label }) => label);

  expect(await labels([copy], inFolder)).toEqual(['This computer', 'site VM']);
  expect(await labels([copy], inNewWorktree)).toEqual(['This computer', 'site VM', 'New VM']);
  expect(await labels([mounted], inNewWorktree)).toEqual(['This computer', 'site VM']);
  expect(await labels([copy], inWorktree(PORTAL))).toEqual(['This computer', 'New VM']);
});

it('offers nothing outside a project or a repository, nor without devvm', async () => {
  expect(await runsIn([], undefined).read(inFolder)).toEqual({ vm: null, choices: [] });
  expect(await runsIn(undefined, { path: SITE }).read(inFolder)).toEqual({ vm: null, choices: [] });
  expect(await runsIn([copy], saved).read({ mode: 'folder' })).toEqual({ vm: null, choices: [] });
});

it('names the project’s VM while devvm can’t be asked', async () => {
  expect(await runsIn(undefined, saved).read(inFolder)).toMatchObject({
    vm: SITE,
    choices: [{ vm: null }, { vm: SITE, label: 'site VM' }],
  });
});

it('gives way to this computer when the project’s VM is gone, and makes the one still to be made', async () => {
  const gone = runsIn([], { path: SITE, vm: '/work' });
  const unmade = runsIn([], saved);

  expect(await gone.usual(inFolder)).toBeNull();
  expect(await unmade.read(inFolder)).toMatchObject({
    vm: SITE,
    choices: [{}, { label: 'New VM' }],
  });
  expect(await unmade.usual(inNewWorktree)).toBe(NEW_VM);
});

it('runs a project’s crons in a VM that holds it, and otherwise in one of its own', async () => {
  const workspace = vmAt('/work', false);

  const vmFor = (vms: Vm[] | undefined, vm?: string) =>
    runsIn(vms, { path: SITE, vm }).ofProject(SITE);

  expect(await vmFor([workspace])).toBe('/work');
  expect(await vmFor([workspace, copy])).toBe(SITE);
  expect(await vmFor([workspace, copy], '/work')).toBe('/work');
  expect(await vmFor([])).toBe(SITE);
  expect(await vmFor([], '/work')).toBe(SITE);
  expect(await vmFor(undefined)).toBe(SITE);
});

it('leaves a chat to its project’s settings when nothing here has a say', async () => {
  expect(await runsIn([copy], { path: SITE }).usual(inFolder)).toBeUndefined();
  expect(await runsIn([copy], undefined).usual({ mode: 'folder' })).toBeUndefined();
});

it('keeps a chat about a directory in a VM in that VM', async () => {
  const place = { folder: inVm(SITE), mode: 'folder' as const };

  expect(await runsIn([copy], saved).usual(place)).toBe(SITE);
});

it('takes a picked VM along to the next place, or the nearest it offers', async () => {
  const there = runsIn([copy], { path: SITE });

  expect(pickedRunsIn(await there.read(inNewWorktree), PORTAL)).toBe(NEW_VM);
  expect(pickedRunsIn(await there.read(inFolder), NEW_VM)).toBe(SITE);
});
