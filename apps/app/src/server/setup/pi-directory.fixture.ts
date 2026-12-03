import { afterAll, beforeAll } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// oxlint-disable-next-line visor/comments
/**
 * Points Pi at a directory of this test file's own while its tests run. Signing in saves a device id
 * and a model list in Pi's directory, which must never be the owner's ~/.pi/agent.
 */
export const ownPiDirectory = () => {
  const directory = mkdtempSync(join(tmpdir(), 'visor-test-pi-'));
  const previous = process.env.PI_CODING_AGENT_DIR;

  beforeAll(() => {
    process.env.PI_CODING_AGENT_DIR = directory;
  });

  afterAll(() => {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;

    rmSync(directory, { recursive: true, force: true });
  });

  return directory;
};
