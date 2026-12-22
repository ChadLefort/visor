import { expect, test } from 'bun:test';

import { usualRunsIn, vmsHolding } from './runs-in';

const site = { path: '/work/site', vm: '/work/site' };

test("a chat runs in its project's VM only where that VM holds the folder", () => {
  const worktree = (path: string) => ({
    project: site,
    place: { kind: 'existing' as const, worktree: { path, branch: 'portal' } },
  });

  expect(usualRunsIn({ project: site, place: { kind: 'folder' } }).vm).toBe('/work/site');
  expect(usualRunsIn(worktree('/work/site/.worktrees/portal')).vm).toBe('/work/site');
  expect(usualRunsIn(worktree('/work/site.worktrees/portal')).vm).toBeNull();
});

test('a chosen directory takes the VM of the project saved there', () => {
  const chosen = (path: string) =>
    usualRunsIn({ place: { kind: 'chosen', path, label: path }, projects: [site] });

  expect(chosen('/work/site')).toEqual({ folder: '/work/site', vm: '/work/site' });
  expect(chosen('/work/notes')).toEqual({ folder: '/work/notes', vm: null });
  expect(usualRunsIn({ place: { kind: 'folder' } })).toEqual({ folder: undefined, vm: null });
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
