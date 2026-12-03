import { expect, it } from 'bun:test';
import { lstat, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { PiForkRejectionSchema, PiForkSchema } from '@visor/shared/chats/pi-handoff';
import type { PiForkInput } from '@visor/shared/chats/pi-handoff';
import * as z from 'zod';

import { canRefreshPiForkAttempt, refreshPiForkAttempt } from '~/web/pi-handoff/attempt';

import { createPiForkActions } from './actions';
import { openPiForkArtifacts } from './artifacts';
import type { PiForkSource } from './context';
import { forkFixture } from './pi-handoff.fixture';

type ForkFixture = Awaited<ReturnType<typeof forkFixture>>;

const otherRequestDirectory = async (fixture: ForkFixture, missingMessage: string) => {
  const id = (await readdir(fixture.artifactsRoot)).find(
    (candidate) => candidate !== fixture.fork.id,
  );

  if (!id) throw new Error(missingMessage);

  return join(fixture.artifactsRoot, id);
};

const reopenedActions = async (fixture: ForkFixture) => {
  const reopened = await openPiForkArtifacts({
    root: fixture.artifactsRoot,
    forbiddenRoots: [fixture.cwd, fixture.bundle],
  });

  return createPiForkActions({
    artifacts: reopened,
    capture: async () => {
      throw new Error('Rejected request must not recapture.');
    },
  });
};

const advancedSource = (current: PiForkSource): PiForkSource => ({
  ...current,
  checkpointId: 'advanced-checkpoint',
  messages: [
    ...current.messages,
    { role: 'user', content: 'New checkpoint message', timestamp: 4000 },
  ],
});

const expectExplicitRefresh = async (
  fixture: ForkFixture,
  actions: ReturnType<typeof createPiForkActions>,
  attempt: Parameters<typeof refreshPiForkAttempt>[0],
) => {
  expect(canRefreshPiForkAttempt(attempt)).toBe(true);
  let allocatedIds = 0;

  const refreshed = await refreshPiForkAttempt(
    attempt,
    () => actions.prepare('PROJ-42'),
    () => {
      allocatedIds++;

      return 'explicit-new-request';
    },
  );

  expect(allocatedIds).toBe(1);
  expect(refreshed.request).toEqual({
    requestId: 'explicit-new-request',
    checkpointId: 'advanced-checkpoint',
  });

  const created = await actions.create('owner', 'PROJ-42', refreshed.request);

  if (!z.validate(PiForkSchema, created)) throw new Error('Expected the refreshed fork.');

  expect((await fixture.artifacts.read('owner', 'PROJ-42', created.id)).jsonl).toContain(
    'New checkpoint message',
  );
};

it('retains known stale rejection and permits only explicit reprepare with a new request', async () => {
  const fixture = await forkFixture();
  let current = fixture.source;
  let captures = 0;

  const actions = createPiForkActions({
    artifacts: fixture.artifacts,
    capture: async () => {
      captures++;

      return current;
    },
  });

  try {
    const preparation = await actions.prepare('PROJ-42');
    const request = { requestId: 'stale-attempt', checkpointId: preparation.checkpointId };

    current = advancedSource(current);

    const result = await actions.create('owner', 'PROJ-42', request);

    expect(z.validate(PiForkRejectionSchema, result)).toBe(true);

    const rejectedDirectory = await otherRequestDirectory(
      fixture,
      'Missing retained request directory.',
    );

    expect(await readdir(rejectedDirectory)).toEqual(['rejection.json']);
    expect((await lstat(join(rejectedDirectory, 'rejection.json'))).mode & 0o777).toBe(0o600);

    const resumedActions = await reopenedActions(fixture);

    expect(await resumedActions.create('owner', 'PROJ-42', request)).toEqual(result);
    expect(captures).toBe(2);
    await expect(
      actions.create('owner', 'PROJ-42', { ...request, checkpointId: current.checkpointId }),
    ).rejects.toThrow('different payload');
    await expectExplicitRefresh(fixture, actions, { request, result });
    expect(await readdir(rejectedDirectory)).toEqual(['rejection.json']);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

const unrefreshableAttempts = (request: PiForkInput) => [
  { request },
  {
    request,
    result: {
      kind: 'rejected' as const,
      code: 'STALE_CHECKPOINT' as const,
      requestId: 'different-request',
      checkpointId: request.checkpointId,
    },
  },
  {
    request,
    result: {
      kind: 'rejected' as const,
      code: 'STALE_CHECKPOINT' as const,
      requestId: request.requestId,
      checkpointId: 'different-checkpoint',
    },
  },
];

const refreshSpies = () => {
  const calls = { preparations: 0, identities: 0 };

  return {
    calls,
    reprepare: async () => {
      calls.preparations++;

      return { checkpointId: 'new-checkpoint' };
    },
    allocate: () => {
      calls.identities++;

      return 'must-not-allocate';
    },
  };
};

it('keeps request identity and partial files after timeout or failed refresh', async () => {
  const fixture = await forkFixture();

  const request: PiForkInput = {
    requestId: 'timed-out-attempt',
    checkpointId: fixture.source.checkpointId,
  };

  const actions = createPiForkActions({
    artifacts: fixture.artifacts,
    capture: async () => {
      throw new Error('Fixture capture timeout');
    },
  });

  const { calls, reprepare, allocate } = refreshSpies();

  try {
    await expect(actions.create('owner', 'PROJ-42', request)).rejects.toThrow('timeout');

    const directory = await otherRequestDirectory(fixture, 'Missing uncertain request directory.');

    await writeFile(join(directory, 'session.jsonl'), 'partial-fixture', {
      mode: 0o600,
      flag: 'wx',
    });
    await expect(actions.create('owner', 'PROJ-42', request)).rejects.toThrow(
      'incomplete or uncertain',
    );

    for (const attempt of unrefreshableAttempts(request)) {
      expect(canRefreshPiForkAttempt(attempt)).toBe(false);
      await expect(refreshPiForkAttempt(attempt, reprepare, allocate)).rejects.toThrow(
        'pre-effect rejection',
      );
    }

    expect(calls.preparations).toBe(0);
    expect(calls.identities).toBe(0);
    await expect(
      refreshPiForkAttempt(
        { request, result: { kind: 'rejected', code: 'STALE_CHECKPOINT', ...request } },
        async () => {
          throw new Error('Fixture preparation timeout');
        },
        allocate,
      ),
    ).rejects.toThrow('preparation timeout');
    expect(calls.identities).toBe(0);
    expect(await readFile(join(directory, 'session.jsonl'), 'utf8')).toBe('partial-fixture');
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});
