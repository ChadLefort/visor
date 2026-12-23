import { expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ConversationId, DocumentReader } from '@earendil-works/pi-durable';
import type { Stage } from '@visor/shared/chats/ticket';

import { ItemDoc, ParentDoc, readOwnedItem, WorkspaceDoc } from './documents';

const migrate = (value: object) => WorkspaceDoc.definition.migrate?.(value as never, 1);

test('workspace docs from the old managed protocol keep their worktree and services', () => {
  expect(
    migrate({
      spec: {
        sourceRepo: '/dev/site',
        managedRoot: '/dev/site.worktrees',
        resourceId: 'item-1',
        branch: 'task-1-upgrade',
        baseCommit: 'a'.repeat(40),
        servicePlan: {
          catalogRevision: 'v1',
          serviceIds: ['astro-site'],
          services: ['astro-site'],
        },
      },
      planId: 'plan',
      services: { leaseId: 'lease' },
    }),
  ).toEqual({
    sourceRepo: '/dev/site',
    workspace: '/dev/site.worktrees/item-1',
    branch: 'task-1-upgrade',
    baseCommit: 'a'.repeat(40),
    services: ['astro-site'],
  });
  expect(migrate({})).toEqual({});
});

test('older workflow decisions retain their planned skips without leaking legacy fields', () => {
  const migrated = ItemDoc.definition.migrate?.(
    { item: { stage: 'branch', skipReproduce: true, sentNow: ['1'] } },
    1,
  );

  expect(migrated?.item).toMatchObject({
    stage: 'branch',
    stagePlan: ['research', 'branch', 'implement', 'validate', 'review', 'publish', 'babysit'],
  });
  expect(migrated?.item).not.toHaveProperty('skipReproduce');
  expect(migrated?.item).not.toHaveProperty('sentNow');
});

test('items planned from the fixed stages keep them as their outline, which shows what they skipped', () => {
  const migrate = (item: object, from: number) =>
    ItemDoc.definition.migrate?.({ item } as never, from)?.item;

  const planned = { kind: 'coding', stage: 'implement', stagePlan: ['research', 'implement'] };

  expect(migrate(planned, 2)).toMatchObject({
    stageOutline: [
      'research',
      'branch',
      'reproduce',
      'implement',
      'validate',
      'review',
      'publish',
      'babysit',
    ],
  });
  expect(migrate({ kind: 'coding', stage: 'research' }, 2)).not.toHaveProperty('stageOutline');
  expect(migrate({ kind: 'general', stage: 'research', stagePlan: [] }, 2)).not.toHaveProperty(
    'stageOutline',
  );
});

test('an item from a dev container moves to this computer with its worktree, and others stay put', () => {
  const item = { kind: 'coding', stage: 'implement', workspace: '/dev/site.worktrees/one' };
  const doc = { sourceRepo: '/dev/site', workspace: '/dev/site.worktrees/one', services: ['web'] };

  const moved = (workspaceRuntime: string, container?: object) =>
    ItemDoc.definition.migrate?.({ item: { ...item, workspaceRuntime, container } } as never, 3)
      ?.item;

  const placed = (mode: string) => WorkspaceDoc.definition.migrate?.({ ...doc, mode }, 2);

  expect(moved('container', { project: 'site-one' })).toEqual(item as never);
  expect(moved('vm')).toEqual({ ...item, workspaceRuntime: 'vm' } as never);
  expect(placed('container')).toEqual(doc);
  expect(placed('vm')).toEqual({ ...doc, mode: 'vm' });
});

test('older delegates keep their owner on upgrade', () => {
  expect(ParentDoc.definition.migrate?.({ owner: 3, readOnly: true }, 1)).toEqual({
    owner: 3 as ConversationId,
  });
});

test('delegates read their owner’s item as it is now, whatever they saved themselves', async () => {
  const owner = 1 as ConversationId;
  const child = 2 as ConversationId;
  let stage: Stage = 'research';

  const read = {
    snapshot: async (doc: unknown, id: ConversationId) => {
      if (doc === ParentDoc && id === child) {
        return {
          owner,
          execution: { authority: { readOnly: true, guarded: true, sandboxed: true } },
        };
      }

      if (doc === ItemDoc && id === owner) {
        return { item: { kind: 'coding', stage, status: 'running', sandboxed: true } };
      }

      return undefined;
    },
  } as unknown as DocumentReader;

  expect(await readOwnedItem(read, child, BACKGROUND_CONTEXT)).toMatchObject({
    owner,
    item: { stage: 'research', sandboxed: true },
  });
  stage = 'implement';
  expect((await readOwnedItem(read, child, BACKGROUND_CONTEXT)).item?.stage).toBe('implement');
});
