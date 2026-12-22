// oxlint-disable-next-line visor/comments -- usage for an outside launcher
// Usage: bun containers-driver.fixture.tsx '<json script>' — prints one JSON line with captured
// frames and managed commands answered by fixture runners (no Docker). Its launcher points
// XDG_CONFIG_HOME at an empty home, so the shell loads the default config.

import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { testRender } from '@opentui/react/test-utils';
import { AppShell } from '@visor/cli-shared/app/AppShell';
import { noChats } from '@visor/cli-shared/chat/backend/backend.fixture';
import { noGithub } from '@visor/cli-shared/features/github/client.fixture';
import { managedClient } from '@visor/cli-shared/managed/client';
import type { ManagedRunner } from '@visor/cli-shared/managed/client';
import { genericProvider } from '@visor/cli-shared/managed/generic-provider';
import { queryClient } from '@visor/cli-shared/query-client';
import type { ManagedEndpoint } from '@visor/shared/cli/managed-services';
import { execa } from 'execa';
import { z } from 'zod';

import { loadConfig } from '~/config';
import { definition } from '~/definition';

import { scriptSchema } from './containers-steps.fixture';
import type { Step } from './containers-steps.fixture';

const WAIT_TIMEOUT_MS = 15_000;
const POLL_MS = 10;
const MAX_FOCUS_MOVES = 20;

// Wrapping every update in act() is not possible across the native renderer boundary.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });

const script = scriptSchema.parse(JSON.parse(process.argv[2] ?? ''));

const git = (cwd: string, ...args: string[]) =>
  execa('git', ['-c', 'core.hooksPath=/dev/null', ...args], { cwd });

const endpoints = (workspace: string, services: string[]): ManagedEndpoint[] =>
  services.map((service, index) => ({
    service,
    port: 54_001 + index,
    origin: `http://${basename(workspace).toLowerCase()}.${service}.repo.localhost`,
  }));

const project = (workspace: string) => ({
  project: `visor-devcontainer-${basename(workspace).toLowerCase()}`,
});

const running = new Map(
  script.running.map((workspace) => [workspace, endpoints(workspace, script.catalog)]),
);

const calls: [string, object][] = [];
let failedOnce = false;

const workspaceOf = (input: object) => z.object({ workspace: z.string() }).parse(input).workspace;

const ok = (result: unknown) => ({ ok: true, result });

const prepare = async (input: object) => {
  const { root, name, branch } = z
    .object({ root: z.string(), name: z.string(), branch: z.string() })
    .parse(input);

  const workspace = join(root, name);

  if (!existsSync(workspace)) {
    await git(script.repo, 'worktree', 'add', '--quiet', workspace, branch);
  }

  const directory = (await git(workspace, 'rev-parse', '--absolute-git-dir')).stdout.trim();

  await writeFile(join(directory, 'managed-container.json'), '{}');

  return ok({ workspace, branch, baseCommit: 'abc1234' });
};

const start = (input: object) => {
  if (script.failStart && !failedOnce) {
    failedOnce = true;

    return { ok: false, error: script.failStart };
  }

  const { workspace, services } = z
    .object({ workspace: z.string(), services: z.array(z.string()) })
    .parse(input);

  running.set(workspace, endpoints(workspace, services.length ? services : script.catalog));

  return ok({
    services: running.get(workspace),
    container: project(workspace),
    notes: ['Test users sign in with the password "password".'],
  });
};

const run: ManagedRunner = async (command, input) => {
  calls.push([command, input]);

  switch (command) {
    case 'services':
      return ok(
        script.catalog.map((id) => ({
          id,
          kind: id.endsWith('api') ? 'api' : 'client',
          dependencies: [],
          setupFiles: [],
        })),
      );
    case 'prepare':
      return prepare(input);
    case 'start':
      return start(input);
    case 'status': {
      const services = running.get(workspaceOf(input)) ?? [];

      return ok({ running: services.length > 0, services, container: project(workspaceOf(input)) });
    }
    case 'stop': {
      const stopped = running.get(workspaceOf(input))?.length ?? 0;

      running.delete(workspaceOf(input));

      return ok({ stopped });
    }
    case 'remove':
      running.delete(workspaceOf(input));

      return ok({ removed: true });
    default:
      return { ok: false, error: `The fixture has no ${command}.` };
  }
};

const setup = await testRender(
  <AppShell
    github={noGithub}
    definition={definition}
    config={{ ...loadConfig(), worktree: { repo: script.repo, root: script.root } }}
    initialView={{ name: 'dev-container' }}
    chats={noChats}
    ring={() => {}}
    onExit={async () => {}}
    appearance={{
      read: async () => undefined,
      choose: async () => {
        throw new Error('This fixture saves no theme.');
      },
    }}
    managed={managedClient({
      select: async () => genericProvider,
      run,
      docker: {
        ready: async () => script.docker,
        workspaces: async () => [...running.keys()],
        run: async () => {
          throw new Error('This fixture runs no Docker.');
        },
      },
    })}
  />,
  { width: script.width, height: script.height },
);

const sleep = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

let lastFrame = '';

const capture = async () => {
  await setup.renderOnce();
  lastFrame = setup.captureCharFrame();

  return lastFrame;
};

const keyListeners = () => setup.renderer.keyInput.listeners('keypress');

// A frame can paint before the new step subscribes its keys, so a match counts once the listeners settle.
const waitForFrame = async (description: string, predicate: (frame: string) => boolean) => {
  const deadline = Date.now() + WAIT_TIMEOUT_MS;
  let stableSince: unknown[] | null = null;

  while (Date.now() < deadline) {
    const listeners = keyListeners();

    if (!predicate(await capture())) {
      stableSince = null;
    } else if (
      stableSince?.length === listeners.length &&
      stableSince.every((listener, index) => listener === listeners[index])
    ) {
      return lastFrame;
    } else {
      stableSince = listeners;
    }

    await sleep(POLL_MS);
  }

  throw new Error(`Timed out waiting for ${description}`);
};

const FOCUSED_ROW = /(^|\s)→\s/;

const focusedLine = (frame: string) =>
  frame.split('\n').find((line) => FOCUSED_ROW.test(line)) ?? '';

const focus = async (text: string) => {
  for (let moves = 0; moves < MAX_FOCUS_MOVES; moves += 1) {
    const frame = await waitForFrame(`a row with "${text}"`, (current) => current.includes(text));

    if (focusedLine(frame).includes(text)) {
      return;
    }

    const lines = frame.split('\n');
    const target = lines.findIndex((line) => line.includes(text));
    const current = lines.findIndex((line) => FOCUSED_ROW.test(line));
    const before = focusedLine(frame);

    setup.mockInput.pressKey(target > current ? 'j' : 'k');
    await waitForFrame(`focus to move toward "${text}"`, (next) => focusedLine(next) !== before);
  }

  throw new Error(`Could not focus "${text}"`);
};

const frames: Record<string, string> = {};

const runStep = async (step: Step) => {
  switch (step.type) {
    case 'press':
      setup.mockInput.pressKey(step.key);

      return;
    case 'type':
      await setup.mockInput.typeText(step.text);
      await waitForFrame(`"${step.text}" typed`, (frame) => frame.includes(step.text));

      return;
    case 'wait':
      await waitForFrame(`"${step.text}"`, (frame) => frame.includes(step.text));

      return;
    case 'focus':
      await focus(step.text);

      return;
    case 'snapshot':
      frames[step.name] = await capture();
  }
};

let failure: string | undefined;

try {
  for (const step of script.steps) {
    await runStep(step);
  }
} catch (error) {
  failure = `${error instanceof Error ? error.message : String(error)}\n${lastFrame
    .split('\n')
    .map((line) => line.trimEnd())
    .filter(Boolean)
    .join('\n')}`;
} finally {
  queryClient.clear();
  setup.renderer.destroy();
}

process.stdout.write(
  `${JSON.stringify({ frames, calls, ...(failure ? { error: failure } : {}) })}\n`,
);
process.exit(0);
