import { afterEach, expect, it } from 'bun:test';
import { join } from 'node:path';

import { inVm } from '@visor/shared/vms/in-vm';
import { pickedRunsIn, runsInLabel } from '@visor/shared/vms/runs-in';
import { NEW_VM } from '@visor/shared/vms/vm-protocol';
import type { Vm } from '@visor/shared/vms/vm-protocol';

import { makeRepo, removeRepos } from '~/server/git/repo.fixture';
import { unreadableVm } from '~/server/vms/unreadable-vm.fixture';

import { createRunsIn } from './runs-in';

afterEach(removeRepos);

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

const runsIn = (
  vms: Vm[] | undefined,
  project: { path: string; vm?: string | null; filesPicked?: boolean } | undefined,
  hasRepository = async () => true,
) =>
  createRunsIn({
    hasRepository,
    readSettings: async () => ({ jiraProjects: { SHOP: ['/work/gone', SITE] } }),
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
  expect(await labels([copy], inWorktree(PORTAL))).toEqual(['This computer', 'portal VM']);
  expect(await labels([], inNewWorktree)).toEqual(['This computer', 'site VM', 'New VM']);
});

it('offers nothing outside a project or a repository, nor without devvm', async () => {
  expect(await runsIn([], undefined).read(inFolder)).toEqual({ vm: null, choices: [] });
  expect(await runsIn(undefined, { path: SITE }).read(inFolder)).toEqual({ vm: null, choices: [] });
  expect(await runsIn([copy], saved).read({ mode: 'folder' })).toEqual({ vm: null, choices: [] });
});

it('makes no VM for a project that is not in a Git repository, as there is nothing to copy', async () => {
  const plain = runsIn([], saved, async () => false);

  expect(await plain.read(inFolder)).toEqual({ vm: null, choices: [] });
  expect(await plain.read(inNewWorktree)).toEqual({ vm: null, choices: [] });

  const shared = runsIn([mounted], { path: SITE }, async () => false);

  expect((await shared.read(inFolder)).choices.map(({ label }) => label)).toEqual([
    'This computer',
    'site VM',
  ]);
});

it('looks for the repository above a project, and takes a directory outside one for what it is', async () => {
  const { root, path } = await makeRepo({ 'packages/shop/README.md': 'hello\n' });

  const labels = async (folder: string) => {
    const place = createRunsIn({
      readSettings: async () => ({}),
      projects: async () => [{ path: folder }],
      vms: async () => [],
      vmHolding: async () => undefined,
    });

    return (await place.read({ folder, mode: 'folder' })).choices.map(({ label }) => label);
  };

  expect(await labels(path)).toEqual(['This computer', runsInLabel(path)]);
  expect(await labels(join(path, 'packages/shop'))).toEqual(['This computer', 'shop VM']);
  expect(await labels(root)).toEqual([]);
});

it('names the project’s VM while devvm can’t be asked', async () => {
  expect(await runsIn(undefined, saved).read(inFolder)).toMatchObject({
    vm: SITE,
    choices: [{ vm: null }, { vm: SITE, label: 'site VM' }],
  });
});

it('starts nothing on this computer when the project’s VM is gone, and makes the one still to be made', async () => {
  const gone = runsIn([], { path: SITE, vm: '/work' });
  const unmade = runsIn([], saved);

  await expect(gone.usual(inFolder)).rejects.toThrow('isn’t there any more');
  await expect(gone.usual(inNewWorktree)).rejects.toThrow('isn’t there any more');
  expect(await unmade.read(inFolder)).toMatchObject({
    vm: SITE,
    choices: [{}, { label: 'site VM' }],
  });
  expect(await unmade.usual(inNewWorktree)).toBe(SITE);
  expect(await runsIn([vmAt('/work', false)], saved).usual(inNewWorktree)).toBe('/work');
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

it('asks where a project runs and for its files until each has an answer', async () => {
  const asks = async (project: Parameters<typeof runsIn>[1]) =>
    (await runsIn([], project).read(inNewWorktree)).asks;

  expect(await asks({ path: SITE })).toEqual({ project: SITE, where: true, files: true });
  expect(await asks({ path: SITE, vm: null })).toEqual({
    project: SITE,
    where: false,
    files: true,
  });
  expect(await asks({ ...saved, filesPicked: true })).toBeUndefined();
  expect(await asks(undefined)).toBeUndefined();

  const withoutDevvm = runsIn(undefined, { path: SITE });

  expect((await withoutDevvm.read(inNewWorktree)).asks).toBeUndefined();
});

it('runs a project that was never asked, or that chose this computer, on this computer', async () => {
  expect(await runsIn([copy], { path: SITE }).usual(inNewWorktree)).toBeUndefined();
  expect(await runsIn([copy], { path: SITE, vm: null }).usual(inNewWorktree)).toBeUndefined();
});

it('finds a Jira ticket’s project by its key, leaving out one that is gone', async () => {
  const place = { mode: 'worktree' as const };

  expect(await runsIn([], saved).read({ ...place, ticket: 'SHOP-7' })).toMatchObject({ vm: SITE });
  expect(await runsIn([], saved).read({ ...place, ticket: 'NONE-7' })).toEqual({
    vm: null,
    choices: [],
  });
});

it('starts no chat on this computer because devvm can’t read the VM it belongs in', async () => {
  const placeFor = (unreadable: string, vm?: string) =>
    createRunsIn({
      hasRepository: async () => true,
      readSettings: async () => ({}),
      projects: async () => [{ path: SITE, ...(vm ? { vm } : {}) }],
      vms: unreadableVm(unreadable),
      vmHolding: async () => undefined,
    });

  await expect(placeFor('/work', '/work').usual(inFolder)).rejects.toThrow('Fix the file');
  await expect(placeFor('/work', '/work').ofProject(SITE)).rejects.toThrow('Fix the file');
  await expect(placeFor(PORTAL).usual(inWorktree(PORTAL))).rejects.toThrow('Fix the file');

  expect(await placeFor('/work/other').usual(inWorktree(PORTAL))).toBeUndefined();
});
