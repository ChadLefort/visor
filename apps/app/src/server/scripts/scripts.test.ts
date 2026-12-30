import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import type { PromptInput } from '@earendil-works/pi-durable';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';

import { createMemorySecretRows } from '~/server/database/secret-rows';
import type { Application } from '~/server/runtime/application';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { BoardDoc, ItemDoc } from '~/server/workflow/documents';

import { createScripts } from './scripts';
import { createScriptsExtension } from './tool';

const OWNER = { id: 'owner', username: 'owner', name: 'Owner' };
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const scriptsDirectory = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-scripts-'));
  const directory = join(root, 'scripts');

  cleanup.push(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(directory, 'lib'), { recursive: true });
  await writeFile(
    join(directory, 'greet.ts'),
    'console.log(`hi ${Bun.argv[2]} from ${Bun.env.HOME_NAME}`);\n',
  );
  await writeFile(join(directory, 'slow.sh'), 'sleep 5\n');
  await writeFile(join(directory, 'stubborn.sh'), "trap '' TERM\nsleep 30 &\nwait\n");
  await writeFile(join(directory, '.env'), "HOME_NAME='the cottage'\n");
  await writeFile(join(directory, 'lib', 'helper.ts'), 'export {};\n');
  await writeFile(join(directory, 'greet.test.ts'), 'export {};\n');
  await writeFile(join(directory, 'tsconfig.json'), '{}\n');

  return { root, folder: directory };
};

test('scripts run with their arguments and .env, and a slow one is stopped', async () => {
  const { folder: directory } = await scriptsDirectory();
  const scripts = createScripts({ folder: directory });

  expect(await scripts.list()).toEqual(['greet.ts', 'slow.sh', 'stubborn.sh']);
  expect(await scripts.run('greet.ts', { args: ['Chell'] })).toEqual({
    exitCode: 0,
    stdout: 'hi Chell from the cottage\n',
    stderr: '',
    timedOut: false,
  });
  expect((await scripts.run('slow.sh', { timeoutMs: 200 })).timedOut).toBe(true);
  await expect(scripts.run('lib/helper.ts')).rejects.toThrow(
    'The scripts are: greet.ts, slow.sh, stubborn.sh.',
  );
});

test('a character split across two chunks of output stays whole', async () => {
  const { folder } = await scriptsDirectory();

  await writeFile(
    join(folder, 'split.sh'),
    "printf '\\303'; printf '\\303' >&2; sleep 0.2; printf '\\251\\n'; printf '\\251\\n' >&2\n",
  );

  const { stdout, stderr } = await createScripts({ folder }).run('split.sh');

  expect({ stdout, stderr }).toEqual({ stdout: 'é\n', stderr: 'é\n' });
});

test('long output is cut without stopping the script, and a missing runner says it never started', async () => {
  const { folder } = await scriptsDirectory();
  const scripts = createScripts({ folder });

  await writeFile(
    join(folder, 'long.sh'),
    'head -c 300000 /dev/zero | tr "\\0" x\nsleep 0.1\necho finished >&2\n',
  );
  await writeFile(join(folder, 'any.py'), '');

  const long = await scripts.run('long.sh');

  expect(long).toMatchObject({ exitCode: 0, stderr: 'finished\n' });
  expect(long.stdout).toBe(`${'x'.repeat(64_000)}\n…cut at 64000 characters`);

  const missing = await scripts.run('any.py', { env: { PATH: folder } });

  expect(missing.exitCode).toBeNull();
  expect(missing.stderr).toContain('python3');
});

test('a chat learns where scripts go even before there is one', async () => {
  const { root, folder: directory } = await scriptsDirectory();

  const read = {
    snapshot: async (doc: unknown) => (doc === ItemDoc ? { item: { kind: 'chat' } } : undefined),
  };

  const told = (folder: string) =>
    createScriptsExtension(createScripts({ folder })).sections?.[0]?.render(
      { conversationId: 1, read, agent: { tools: [] } } as unknown as PromptInput,
      BACKGROUND_CONTEXT,
    );

  expect(await told(directory)).toContain(`${directory}: greet.ts, slow.sh, stubborn.sh`);
  expect(await told(join(root, 'none'))).toContain(`${join(root, 'none')}, is empty`);
});

test('.env reads like a shell profile: export, comments, quotes and multi-line values', async () => {
  const { folder: directory } = await scriptsDirectory();

  // A shell script, since Bun would read the .env in its directory on its own.
  await writeFile(join(directory, 'vars.sh'), 'printf "%s|" "$A" "$B" "$C" "$D" "$E"\n');
  await writeFile(
    join(directory, '.env'),
    [
      '# a comment',
      'export A=1 # trailing',
      'B="two words"',
      "C='keeps # this'",
      'D="first',
      'second"',
      '  E = spaced  ',
    ].join('\n'),
  );

  const { stdout } = await createScripts({ folder: directory }).run('vars.sh');

  expect(stdout).toBe('1|two words|keeps # this|first\nsecond|spaced|');
});

test('a script that ignores SIGTERM is killed, and an aborted call never starts one', async () => {
  const { folder: directory } = await scriptsDirectory();
  const scripts = createScripts({ folder: directory, killGraceMs: 100 });
  const started = Date.now();

  expect((await scripts.run('stubborn.sh', { timeoutMs: 100 })).timedOut).toBe(true);
  expect(Date.now() - started).toBeLessThan(3000);
  await expect(scripts.run('greet.ts', { signal: AbortSignal.abort() })).rejects.toThrow();

  const controller = new AbortController();

  const loading = createScripts({
    folder: directory,
    env: async () => {
      controller.abort();

      return {};
    },
  });

  await expect(loading.run('stubborn.sh', { signal: controller.signal })).rejects.toThrow();
});

const settle = async (app: Application, key: string) => {
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[key];
  const conversation = id && (await app.harness.conversation(id, BACKGROUND_CONTEXT));

  await conversation?.waitForIdle(BACKGROUND_CONTEXT);
};

test('a chat without a project can run the scripts, and a project chat never sees them', async () => {
  const { root } = await scriptsDirectory();
  const { options, faux } = createFixtureModels();
  const systems: string[] = [];
  const results: string[] = [];

  await Bun.spawn(['git', 'init', '--quiet', root]).exited;

  faux.setResponses(
    Array.from({ length: 10 }, () => (transcript) => {
      const last = transcript.messages.at(-1);
      const done = transcript.messages.filter((message) => message.role === 'toolResult').length;

      systems.push(
        JSON.stringify(transcript.messages.filter((message) => message.role === 'system')),
      );

      if (done === 0) {
        return fauxAssistantMessage(fauxToolCall('tool_search', { query: 'run_script' }), {
          stopReason: 'toolUse',
        });
      }

      if (done === 1) {
        return fauxAssistantMessage(
          fauxToolCall('run_script', { name: 'greet.ts', args: ['Visor'] }),
          {
            stopReason: 'toolUse',
          },
        );
      }

      if (last?.role === 'toolResult') results.push(JSON.stringify(last.content));

      return fauxAssistantMessage('Done.');
    }),
  );

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(() => app.close());

  const general = await app.chats.createChat({ content: 'Say hi.', mode: 'folder' }, OWNER);

  await settle(app, general.key);

  expect(systems[0]).toContain('greet.ts, slow.sh');
  expect(results[0]).toContain('hi Visor from the cottage');

  const project = await app.chats.createChat(
    { content: 'Say hi.', folder: root, mode: 'folder' },
    OWNER,
  );

  await settle(app, project.key);

  expect(systems.at(-1)).not.toContain('greet.ts');
  expect(results.at(-1)).toContain('Tool run_script is not available');
});

test.each([
  { connected: true, failedGoogle: false, expected: 'home-url home-token google-token' },
  { connected: false, failedGoogle: false, expected: 'no-home-url no-home-token no-google-token' },
  { connected: true, failedGoogle: true, expected: 'home-url home-token no-google-token' },
])(
  'profile scripts receive connector credentials and tolerate Google refresh failure: $expected',
  async ({ connected, failedGoogle, expected }) => {
    const { root, folder: directory } = await scriptsDirectory();

    await writeFile(
      join(directory, 'env.ts'),
      `console.log([
    process.env.HASS_URL === 'https://home.fixture.invalid' ? 'home-url' : 'no-home-url',
    process.env.HASS_TOKEN === 'fixture-home-token' ? 'home-token' : 'no-home-token',
    process.env.GOOGLE_WORKSPACE_CLI_TOKEN === 'fixture-google-token' ? 'google-token' : 'no-google-token',
  ].join(' '));`,
    );

    const { options, faux } = createFixtureModels();

    faux.setResponses([
      fauxAssistantMessage(fauxToolCall('tool_search', { query: 'run_script' }), {
        stopReason: 'toolUse',
      }),
      fauxAssistantMessage(fauxToolCall('run_script', { name: 'env.ts' }), {
        stopReason: 'toolUse',
      }),
      fauxAssistantMessage('Done.'),
    ]);

    const secrets = createMemorySecretRows(
      connected
        ? {
            'home-assistant': { url: 'https://home.fixture.invalid', token: 'fixture-home-token' },
            google: {
              clientId: 'fixture-client',
              clientSecret: 'fixture-secret',
              refreshToken: 'fixture-refresh',
            },
          }
        : {},
    );

    const app = await openFixtureApplication({
      config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
      storage: new MemoryStorage(),
      modelOptions: options,
      secrets,
      homeAssistantFetch: Object.assign(
        async () => Response.json({ version: 'fixture', state: 'RUNNING' }),
        { preconnect: () => {} },
      ),
      googleFetch: Object.assign(
        async () => {
          if (failedGoogle) throw new Error('Fixture refresh failed.');

          return Response.json({ access_token: 'fixture-google-token', expires_in: 3600 });
        },
        { preconnect: () => {} },
      ),
    });

    cleanup.push(() => app.close());

    const chat = await app.chats.createChat(
      { content: 'Check the fixture environment.', mode: 'folder' },
      OWNER,
    );

    await settle(app, chat.key);
    expect(JSON.stringify((await app.conversations.snapshot(chat.key)).messages)).toContain(
      expected,
    );
  },
);

test('a run can use a longer or shorter limit without changing the default', async () => {
  const { folder: directory } = await scriptsDirectory();

  await writeFile(join(directory, 'brief.sh'), 'sleep 0.2\necho finished\n');

  const scripts = createScripts({ folder: directory, killGraceMs: 50 });

  expect((await scripts.run('brief.sh', { timeoutMs: 20 })).timedOut).toBe(true);
  expect((await scripts.run('brief.sh', { timeoutMs: 1000 })).stdout).toBe('finished\n');
  expect((await scripts.run('brief.sh')).timedOut).toBe(false);
});
