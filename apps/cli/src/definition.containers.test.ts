import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { join } from 'node:path';

import { createDevContainerSandbox } from './containers-harness.fixture';
import type { Step } from './containers-steps.fixture';

// These drive the real OpenTUI renderer in a Bun subprocess against a throwaway repository. Fixture
// runners answer the managed commands and Docker, so nothing starts a container.
const TEST_TIMEOUT_MS = 30_000;

const press = (key: string): Step => ({ type: 'press', key });
const wait = (text: string): Step => ({ type: 'wait', text });
const focus = (text: string): Step => ({ type: 'focus', text });
const snapshot = (name: string): Step => ({ type: 'snapshot', name });
const choose = (text: string): Step[] => [focus(text), press('RETURN')];

const GENERIC = 'has no dev container config';

const FAILURE = [
  'Container command failed. Check Docker Desktop, images and private package access.',
  'Last output:',
  'Step 4/9 : RUN npm ci',
  'npm ERR! code E401',
  'npm ERR! //npm.pkg.github.com/:_authToken=ghp_abcdefghijklmnopqrstuvwxyz0123',
  'Full output: /repo/.git/worktrees/fresh/managed-container.log',
].join('\n');

let sandbox: Awaited<ReturnType<typeof createDevContainerSandbox>>;

beforeEach(async () => {
  sandbox = await createDevContainerSandbox();
});

afterEach(async () => {
  await sandbox.cleanup();
});

// Prose wraps with the pane, so it's matched with its line breaks taken out.
const prose = (frame = '') => frame.replace(/\s+/g, ' ');

const requests = (calls: [string, Record<string, unknown>][], command: string) =>
  calls.filter(([name]) => name === command).map(([, input]) => input);

describe('Dev containers', () => {
  it(
    "says when Docker isn't running instead of listing worktrees",
    async () => {
      const { frames, calls } = await sandbox.render({
        docker: false,
        catalog: ['astro-site'],
        steps: [wait("Docker isn't running"), snapshot('docker')],
      });

      expect(prose(frames.docker)).toContain('Start Docker Desktop, then press r');
      expect(calls).toEqual([]);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "lists each worktree's runtime and explains why a host worktree can't move",
    async () => {
      const { frames } = await sandbox.render({
        docker: true,
        catalog: ['astro-site'],
        running: [join(sandbox.root, 'box')],
        steps: [
          wait('not set up'),
          snapshot('pick'),
          ...choose('hosted'),
          wait('runs on the host'),
          snapshot('host'),
        ],
      });

      expect(frames.pick).toContain('New worktree…');
      expect(frames.pick).toMatch(/box\s+running\s+astro-site :54001/);
      expect(frames.pick).toMatch(/fresh\s+not set up/);
      expect(frames.pick).toMatch(/hosted\s+on the host/);
      expect(prose(frames.host)).toContain("can't move into a dev container");
      expect(frames.host).toContain('Remove a worktree…');
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'prepares a worktree as a container, then starts it and shows its services',
    async () => {
      const { frames, calls } = await sandbox.render({
        docker: true,
        catalog: ['astro-site'],
        steps: [
          ...choose('fresh'),
          wait(GENERIC),
          snapshot('generic'),
          press('y'),
          wait('Started in'),
          snapshot('started'),
        ],
      });

      expect(prose(frames.generic)).toContain('generic Node 24 container');
      expect(requests(calls, 'prepare')).toEqual([
        {
          sourceRepo: sandbox.repo,
          root: sandbox.root,
          name: 'fresh',
          branch: 'fresh',
          mode: 'container',
          host: 'fresh',
          setupFiles: [],
        },
      ]);
      expect(requests(calls, 'start')).toEqual([
        { workspace: join(sandbox.root, 'fresh'), services: ['astro-site'], mode: 'container' },
      ]);
      expect(frames.started).toContain('http://fresh.astro-site.repo.localhost');
      expect(frames.started).toContain(':54001');
      expect(frames.started).toContain('container visor-devcontainer-fresh');
      expect(frames.started).toContain('Test users sign in');
      expect(frames.started).toContain('Restart');
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'starts only the service picked from a larger catalog',
    async () => {
      const { calls } = await sandbox.render({
        docker: true,
        catalog: ['shop-api', 'shop-web'],
        steps: [
          ...choose('fresh'),
          wait('All services'),
          ...choose('shop-web'),
          wait(GENERIC),
          press('y'),
          wait('Started in'),
        ],
      });

      expect(requests(calls, 'start')).toEqual([
        {
          workspace: join(sandbox.root, 'fresh'),
          services: ['shop-web'],
          mode: 'container',
        },
      ]);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    "shows a failed start's redacted output, then retries without preparing again",
    async () => {
      const { frames, calls } = await sandbox.render({
        docker: true,
        catalog: ['astro-site'],
        failStart: FAILURE,
        steps: [
          ...choose('fresh'),
          wait(GENERIC),
          press('y'),
          wait('Last output'),
          snapshot('failed'),
          press('r'),
          wait('Started in'),
        ],
      });

      expect(frames.failed).toContain('Container command failed.');
      expect(frames.failed).toContain('npm ERR! code E401');
      expect(frames.failed).toContain('_authToken=[redacted]');
      expect(frames.failed).not.toContain('ghp_');
      expect(frames.failed).toContain(
        'Full output: /repo/.git/worktrees/fresh/managed-container.log',
      );
      expect(requests(calls, 'prepare')).toHaveLength(1);
      expect(requests(calls, 'start')).toHaveLength(2);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'restarts a running container by stopping and starting its services, then stops it',
    async () => {
      const box = join(sandbox.root, 'box');

      const { frames, calls } = await sandbox.render({
        docker: true,
        catalog: ['astro-site'],
        running: [box],
        steps: [
          ...choose('box'),
          wait('Remove dev container…'),
          snapshot('manage'),
          ...choose('Restart'),
          wait('Restarted in'),
          ...choose('Stop'),
          wait('Stopped. Its containers'),
          snapshot('stopped'),
        ],
      });

      expect(frames.manage).toContain('http://box.astro-site.repo.localhost');
      expect(
        calls.filter(([name]) => ['stop', 'start'].includes(name)).map(([name]) => name),
      ).toEqual(['stop', 'start', 'stop']);
      expect(requests(calls, 'start')).toEqual([
        { workspace: box, services: ['astro-site'], mode: 'container' },
      ]);
      expect(frames.stopped).toContain('Start');
      expect(frames.stopped).not.toContain('Restart');
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'removes a dev container after asking, keeps the worktree and offers the worktree removal',
    async () => {
      const box = join(sandbox.root, 'box');

      const { frames, calls } = await sandbox.render({
        docker: true,
        catalog: ['astro-site'],
        running: [box],
        steps: [
          ...choose('box'),
          ...choose('Remove dev container…'),
          wait("Remove box's dev container?"),
          snapshot('confirm'),
          press('y'),
          wait("Removed box's dev container"),
          snapshot('removed'),
          ...choose('Remove the worktree too…'),
          wait('Remove Worktree'),
        ],
      });

      expect(prose(frames.confirm)).toContain('The worktree and its branch stay at');
      expect(requests(calls, 'remove')).toEqual([{ workspace: box }]);
      expect(prose(frames.removed)).toContain('The worktree and its branch are still at');
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'runs the create flow for a new worktree, then sets it up as a container',
    async () => {
      const { calls } = await sandbox.render({
        docker: true,
        catalog: ['astro-site'],
        steps: [
          ...choose('New worktree…'),
          ...choose('Create new branch'),
          wait('Enter new branch name:'),
          { type: 'type', text: 'PROJ-9-header' },
          press('RETURN'),
          ...choose('Local branches'),
          ...choose('main'),
          wait('Enter worktree name:'),
          press('RETURN'),
          wait(GENERIC),
          press('y'),
          wait('Started in'),
        ],
      });

      expect(requests(calls, 'prepare')).toEqual([
        {
          sourceRepo: sandbox.repo,
          root: sandbox.root,
          name: 'PROJ-9-header',
          branch: 'PROJ-9-header',
          mode: 'container',
          host: 'proj-9',
          setupFiles: [],
        },
      ]);
    },
    TEST_TIMEOUT_MS,
  );
});
