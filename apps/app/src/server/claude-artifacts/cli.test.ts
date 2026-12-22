import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { existsSync, watch } from 'node:fs';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { claudeCodeEnv } from '@earendil-works/pi-claude-code/src/provider.ts';

import { publishClaudeArtifact } from './cli';

type Seen = {
  args: string[];
  cwd: string;
  env: Record<string, string>;
  stdin: string;
  staged?: string;
  mode?: number;
};

const jsonLines = (...events: object[]) => events.map((event) => JSON.stringify(event)).join('\n');

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const setEnv = (name: string, value: string) => {
  const previous = process.env[name];

  process.env[name] = value;
  cleanup.push(async () => {
    if (previous === undefined) delete process.env[name];
    else process.env[name] = previous;
  });
};

const FAKE_CLAUDE = [
  `#!${process.execPath}`,
  "import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';",
  "import { join } from 'node:path';",
  'const dir = import.meta.dir;',
  'const read = (name) => readFileSync(join(dir, name), "utf8");',
  'const args = process.argv.slice(2);',
  "if (args[0] === 'auth') {",
  "  process.stdout.write(read('status'));",
  '  process.exit(0);',
  '}',
  "const staged = ['artifact.html', 'artifact.md', 'artifact.svg'].map((name) => join(process.cwd(), name)).find((path) => existsSync(path));",
  'const stdin = await Bun.stdin.text();',
  "writeFileSync(join(dir, 'seen.json'), JSON.stringify({ args, cwd: process.cwd(), env: { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, CLAUDE_CODE_ARTIFACT: process.env.CLAUDE_CODE_ARTIFACT }, stdin, staged: staged && readFileSync(staged, 'utf8'), mode: staged && statSync(staged).mode & 0o777 }));",
  "if (existsSync(join(dir, 'hang'))) {",
  "  writeFileSync(join(dir, 'ready'), '1');",
  '  setInterval(() => {}, 60_000);',
  '} else {',
  "  process.stderr.write(read('stderr'));",
  "  process.stdout.write(read('stdout'));",
  "  process.exit(Number(read('code')));",
  '}',
].join('\n');

const fakeClaude = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'visor-claude-cli-'));
  const command = join(dir, 'claude');

  cleanup.push(() => rm(dir, { recursive: true, force: true }));
  await writeFile(command, FAKE_CLAUDE);
  await chmod(command, 0o700);
  await writeFile(join(dir, 'status'), '{"loggedIn":true}');
  setEnv('PI_CLAUDE_CODE_COMMAND', command);
  // oxlint-disable-next-line visor/comments -- pi-claude-code keeps the provider env at module level
  // A provider auth check earlier in this process can pin another Claude Code over process.env.
  expect(claudeCodeEnv().PI_CLAUDE_CODE_COMMAND).toBe(command);

  const reply = async (stdout: string, { code = 0, stderr = '' } = {}) => {
    await writeFile(join(dir, 'stdout'), stdout);
    await writeFile(join(dir, 'stderr'), stderr);
    await writeFile(join(dir, 'code'), String(code));
  };

  await reply('');

  return {
    dir,
    reply,
    status: (json: string) => writeFile(join(dir, 'status'), json),
    hang: () => writeFile(join(dir, 'hang'), ''),
    ran: () => existsSync(join(dir, 'seen.json')),
    seen: async (): Promise<Seen> => JSON.parse(await readFile(join(dir, 'seen.json'), 'utf8')),
  };
};

const published = (title: string, url: string) =>
  jsonLines(
    { type: 'system', subtype: 'init', tools: ['Artifact', 'Read'] },
    {
      type: 'user',
      message: {
        content: [
          { type: 'tool_result', tool_use_id: 'a1', content: JSON.stringify({ title, url }) },
        ],
      },
    },
    { type: 'result', subtype: 'success' },
  );

const upload = { title: 'T', kind: 'html', content: '<p>x</p>' } as const;

const waitForFile = (dir: string, target: string) => {
  let close = () => {};

  const promise = new Promise<void>((resolve, reject) => {
    if (existsSync(target)) {
      resolve();

      return;
    }

    const watcher = watch(dir, () => {
      if (!existsSync(target)) return;

      watcher.close();
      resolve();
    });

    close = () => watcher.close();
    watcher.on('error', (error) => {
      watcher.close();
      reject(error);
    });

    if (existsSync(target)) {
      watcher.close();
      resolve();
    }
  });

  return { promise, close };
};

describe('publishClaudeArtifact', () => {
  test('stages content inside a private temp directory, strips API keys, maps the config dir, and cleans up after running', async () => {
    const claude = await fakeClaude();

    setEnv('ANTHROPIC_API_KEY', 'sk-ant-secret');
    setEnv('PI_CLAUDE_CODE_CONFIG_DIR', '/custom/claude');
    await claude.reply(published('Status board', 'https://claude.ai/code/artifact/board_1'));

    const artifact = await publishClaudeArtifact({
      title: 'Status board',
      kind: 'html',
      content: '<h1>Live</h1>',
    });

    const seen = await claude.seen();

    expect(artifact).toEqual({
      id: 'board_1',
      title: 'Status board',
      url: 'https://claude.ai/code/artifact/board_1',
    });
    expect(seen.staged).toBe('<h1>Live</h1>');
    expect(seen.mode).toBe(0o600);
    expect(JSON.parse(seen.stdin).message.content[0].text).toContain('<h1>Live</h1>');
    expect(seen.env.CLAUDE_CODE_ARTIFACT).toBe('1');
    expect(seen.env.CLAUDE_CONFIG_DIR).toBe('/custom/claude');
    expect(seen.env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(existsSync(seen.cwd)).toBe(false);
  });

  test('uses haiku and read-only scoped permissions for verbatim uploads', async () => {
    const claude = await fakeClaude();

    await claude.reply(published('T', 'https://claude.ai/artifact/verbatim1'));
    await publishClaudeArtifact(upload);

    const { args, cwd } = await claude.seen();

    expect(args[args.indexOf('--model') + 1]).toBe('haiku');
    expect(args[args.indexOf('--tools') + 1]).toBe('Artifact,Read');
    expect(args[args.indexOf('--allowedTools') + 1]).toBe(
      `Artifact,Read(./artifact.html),Read(/${cwd}/artifact.html)`,
    );
    expect(args).toContain('--strict-mcp-config');
    expect(args).toContain('--no-chrome');
    expect(args).toContain('--no-session-persistence');
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('dontAsk');
    expect(args[args.indexOf('--permission-prompts') + 1]).toBe('none');
  });

  test('omits --model and scopes Write strictly to the staged file when instructions are provided', async () => {
    const claude = await fakeClaude();

    await claude.reply(published('Notes', 'https://claude.ai/artifact/notes1'));
    await publishClaudeArtifact({ title: 'Notes', kind: 'markdown', instructions: 'Write notes' });

    const { args, cwd } = await claude.seen();

    expect(args).not.toContain('--model');
    expect(args[args.indexOf('--tools') + 1]).toBe('Artifact,Read,Write');
    expect(args[args.indexOf('--allowedTools') + 1]).toBe(
      `Artifact,Read(./artifact.md),Read(/${cwd}/artifact.md),Write(./artifact.md),Write(/${cwd}/artifact.md)`,
    );
  });

  test('takes artifact links from successful Artifact tool results, not from Read/Write or failed calls', async () => {
    const claude = await fakeClaude();

    await claude.reply(
      jsonLines(
        { type: 'system', subtype: 'init', tools: ['Artifact', 'ArtifactComments', 'Read'] },
        {
          type: 'assistant',
          message: {
            content: [
              {
                type: 'tool_use',
                id: 'read-1',
                name: 'Read',
                input: { file_path: 'artifact.html' },
              },
              { type: 'tool_use', id: 'art-err', name: 'Artifact', input: { title: 'Failed' } },
              {
                type: 'tool_use',
                id: 'art-ok',
                name: 'Artifact',
                input: { title: 'Release review' },
              },
            ],
          },
        },
        {
          type: 'user',
          message: {
            content: [
              {
                type: 'tool_result',
                tool_use_id: 'read-1',
                content: 'Reference: https://claude.ai/artifact/fromRead',
              },
              {
                type: 'tool_result',
                tool_use_id: 'art-err',
                is_error: true,
                content: 'https://claude.ai/artifact/failed1',
              },
              {
                type: 'tool_result',
                tool_use_id: 'art-ok',
                content: [{ type: 'text', text: 'https://claude.ai/code/artifact/live_123' }],
              },
            ],
          },
        },
        { type: 'result', subtype: 'success', is_error: false, result: 'Done.' },
      ),
    );

    expect(await publishClaudeArtifact(upload)).toEqual({
      id: 'live_123',
      title: 'Release review',
      url: 'https://claude.ai/code/artifact/live_123',
    });
  });

  test('refuses assistant links when Artifact was never invoked, and reads fallback text when it was', async () => {
    const claude = await fakeClaude();

    await claude.reply(
      jsonLines(
        { type: 'system', subtype: 'init', tools: ['Artifact'] },
        {
          type: 'assistant',
          message: { content: [{ type: 'text', text: 'https://claude.ai/artifact/fake99' }] },
        },
        { type: 'result', subtype: 'success', result: 'https://claude.ai/artifact/fake99' },
      ),
    );

    await expect(publishClaudeArtifact(upload)).rejects.toThrow(
      'finished without returning a claude.ai artifact link',
    );

    await claude.reply(
      jsonLines(
        { type: 'system', subtype: 'init', tools: ['Artifact'] },
        {
          type: 'user',
          message: {
            content: [
              {
                type: 'tool_result',
                tool_use_id: 'a1',
                is_error: true,
                content: 'The page needs a title.',
              },
            ],
          },
        },
        { type: 'result', subtype: 'success', result: '' },
      ),
    );

    await expect(publishClaudeArtifact(upload)).rejects.toThrow('It said: The page needs a title.');

    await claude.reply(
      jsonLines(
        { type: 'system', subtype: 'init', tools: ['Artifact'] },
        {
          type: 'assistant',
          message: { content: [{ type: 'tool_use', id: 'a1', name: 'Artifact', input: {} }] },
        },
        {
          type: 'user',
          message: { content: [{ type: 'tool_result', tool_use_id: 'a1', content: 'ok' }] },
        },
        {
          type: 'result',
          subtype: 'success',
          result: 'Published artifact "Canvas" at https://claude.ai/artifact/real77.',
        },
      ),
    );

    expect(await publishClaudeArtifact({ ...upload, title: 'Fallback' })).toEqual({
      id: 'real77',
      title: 'Canvas',
      url: 'https://claude.ai/artifact/real77',
    });
  });

  test('prefers the artifact being updated when multiple artifact links appear', async () => {
    const claude = await fakeClaude();

    await claude.reply(
      jsonLines({
        type: 'user',
        message: {
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'a1',
              content: JSON.stringify({
                title: 'Updated page',
                url: 'https://claude.ai/artifact/target1',
              }),
            },
            {
              type: 'tool_result',
              tool_use_id: 'a2',
              content: 'https://claude.ai/artifact/other2',
            },
          ],
        },
      }),
    );

    expect(await publishClaudeArtifact({ ...upload, artifactId: 'target1' })).toEqual({
      id: 'target1',
      title: 'Updated page',
      url: 'https://claude.ai/artifact/target1',
    });
  });

  test('reports install, login, missing tool and CLI failures cleanly', async () => {
    const claude = await fakeClaude();

    setEnv('PI_CLAUDE_CODE_COMMAND', join(claude.dir, 'missing'));
    await expect(publishClaudeArtifact(upload)).rejects.toThrow('not installed');

    setEnv('PI_CLAUDE_CODE_COMMAND', join(claude.dir, 'claude'));
    await claude.status('{"loggedIn":false}');
    await expect(publishClaudeArtifact(upload)).rejects.toThrow('claude auth login');
    expect(claude.ran()).toBe(false);

    await claude.status('{"loggedIn":true}');
    await claude.reply(jsonLines({ type: 'system', subtype: 'init', tools: ['Read'] }));
    await expect(publishClaudeArtifact(upload)).rejects.toThrow('did not expose the Artifact tool');

    await claude.reply(
      jsonLines({
        type: 'result',
        subtype: 'error_during_execution',
        is_error: true,
        errors: ['quota exceeded'],
      }),
      { code: 1, stderr: 'auth expired' },
    );
    await expect(publishClaudeArtifact(upload)).rejects.toThrow('quota exceeded');
  });

  test('stops the CLI when aborted in flight, and never starts it when already aborted', async () => {
    const claude = await fakeClaude();
    const abortController = new AbortController();
    const ready = waitForFile(claude.dir, join(claude.dir, 'ready'));

    await claude.hang();

    const running = publishClaudeArtifact({ ...upload, signal: abortController.signal });

    try {
      await Promise.race([
        ready.promise,
        running.then(() => {
          throw new Error('Expected CLI command to wait for abort.');
        }),
      ]);
    } finally {
      ready.close();
    }

    abortController.abort();
    await expect(running).rejects.toMatchObject({ name: 'AbortError' });

    await rm(join(claude.dir, 'seen.json'));
    await expect(
      publishClaudeArtifact({ ...upload, signal: abortController.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(claude.ran()).toBe(false);
  });

  test('stops the CLI and says so when it runs past its deadline', async () => {
    const claude = await fakeClaude();
    const deadline = AbortSignal.timeout.bind(AbortSignal);
    const timeout = spyOn(AbortSignal, 'timeout').mockImplementation(() => deadline(100));

    cleanup.push(async () => timeout.mockRestore());
    await claude.hang();
    await expect(publishClaudeArtifact(upload)).rejects.toThrow('timed out');
  });
});
