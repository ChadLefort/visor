import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { stageAgentDesktop } from './agent-desktop';
import { AGENT_DESKTOP } from './agent-desktop-pin';

test('rejects an unpinned archive before writing or executing anything', async () => {
  const download = async () => new Response('not the pinned release');

  await expect(stageAgentDesktop('/never-written', download)).rejects.toThrow('checksum mismatch');
});

test('tries the release again after a failed response, then gives up', async () => {
  let calls = 0;

  const download = async () => {
    calls += 1;

    return new Response('busy', { status: 502 });
  };

  await expect(stageAgentDesktop('/never-written', download, async () => {})).rejects.toThrow(
    'Could not download agent-desktop release.',
  );
  expect(calls).toBe(3);
});

test('permanent HTTP failures are reported without retrying', async () => {
  let calls = 0;

  await expect(
    stageAgentDesktop(
      '/never-written',
      async () => {
        calls += 1;

        return new Response('not found', { status: 404 });
      },
      async () => {
        throw new Error('Unexpected retry');
      },
    ),
  ).rejects.toThrow('HTTP 404');
  expect(calls).toBe(1);
});

test('an interrupted successful response body is retried before verifying the archive', async () => {
  const delays: number[] = [];
  let calls = 0;

  await expect(
    stageAgentDesktop(
      '/never-written',
      async () => {
        calls += 1;

        return calls === 1
          ? new Response(
              new ReadableStream({
                start(controller) {
                  controller.error(new Error('connection reset while reading body'));
                },
              }),
            )
          : new Response('unpinned bytes');
      },
      async (ms) => {
        delays.push(ms);
      },
    ),
  ).rejects.toThrow('checksum mismatch');
  expect(calls).toBe(2);
  expect(delays).toEqual([2000]);
});

test('transient failures can recover and still verify the archive before extraction', async () => {
  const delays: number[] = [];
  let calls = 0;

  await expect(
    stageAgentDesktop(
      '/never-written',
      async () => {
        calls += 1;

        if (calls === 1) throw new Error('connection reset');

        if (calls === 2) return new Response('busy', { status: 503 });

        return new Response('unpinned bytes');
      },
      async (ms) => {
        delays.push(ms);
      },
    ),
  ).rejects.toThrow('checksum mismatch');
  expect(calls).toBe(3);
  expect(delays).toEqual([2000, 4000]);
});

test('the bundled skill documents the release that ships', async () => {
  const skill = await Bun.file(join(import.meta.dir, 'skills/agent-desktop/SKILL.md')).text();

  expect(skill).toContain(`/tree/v${AGENT_DESKTOP.version}/skills/agent-desktop`);
});
