import { expect, it } from 'bun:test';
import { lstat, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { PiForkRejectionSchema, PiForkSchema } from '@visor/shared/chats/pi-handoff';
import type { PiForkInput } from '@visor/shared/chats/pi-handoff';
import * as z from 'zod';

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

const expectNewRequest = async (
  fixture: ForkFixture,
  actions: ReturnType<typeof createPiForkActions>,
) => {
  const { checkpointId } = await actions.prepare('PROJ-42');

  expect(checkpointId).toBe('advanced-checkpoint');

  const created = await actions.create('owner', 'PROJ-42', {
    requestId: 'explicit-new-request',
    checkpointId,
  });

  if (!z.validate(PiForkSchema, created)) throw new Error('Expected the new fork.');

  expect((await fixture.artifacts.read('owner', 'PROJ-42', created.id)).jsonl).toContain(
    'New checkpoint message',
  );
};

it('retains a known stale rejection and takes a new request after a fresh prepare', async () => {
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
    await expectNewRequest(fixture, actions);
    expect(await readdir(rejectedDirectory)).toEqual(['rejection.json']);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

it('keeps request identity and partial files after a timeout', async () => {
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

    expect(await readFile(join(directory, 'session.jsonl'), 'utf8')).toBe('partial-fixture');
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});
