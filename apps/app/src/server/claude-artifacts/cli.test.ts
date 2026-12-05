import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { existsSync, watch } from 'node:fs';
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ClaudeStatus } from '@earendil-works/pi-claude-code/src/claude-cli.ts';

import {
  buildClaudeArtifactArgs,
  claudeArtifactEnvironment,
  parseClaudeArtifactStream,
  publishClaudeArtifact,
} from './cli';

const signedIn: ClaudeStatus = {
  available: true,
  loggedIn: true,
  subscription: true,
  command: '/usr/local/bin/claude',
};

const jsonLines = (...events: object[]) => events.map((event) => JSON.stringify(event)).join('\n');

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

const writeFakeClaude = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'visor-claude-cli-'));

  directories.push(dir);

  const script = join(dir, 'fake-claude');

  const source = [
    `#!${process.execPath}`,
    "import { writeFileSync } from 'node:fs';",
    'const mode = process.env.FAKE_MODE;',
    "if (mode === 'hang') {",
    "  process.on('SIGTERM', () => process.exit(143));",
    "  if (process.env.READY_FILE) writeFileSync(process.env.READY_FILE, '1');",
    '  setInterval(() => {}, 60_000);',
    "} else if (mode === 'cap') {",
    '  const line = (id, title) => JSON.stringify({',
    "    type: 'user',",
    "    message: { content: [{ type: 'tool_result', tool_use_id: id, content: JSON.stringify({ title, url: `https://claude.ai/artifact/${id}` }) }] },",
    '  });',
    "  const pad = 'x'.repeat(4_100_000);",
    "  await Bun.write(Bun.stdout, `${line('dropped1', 'Dropped')}\\n${pad}\\n${line('kept2', 'Kept')}\\n`);",
    '} else {',
    '  const raw = await new Response(Bun.stdin.stream()).text();',
    '  const frame = JSON.parse(raw.trim());',
    "  const text = frame.message?.content?.[0]?.text ?? '';",
    "  const title = /^Title: (.+)$/m.exec(text)?.[1] ?? 'Fallback';",
    '  const out = JSON.stringify({',
    "    type: 'user',",
    "    message: { content: [{ type: 'tool_result', tool_use_id: 'a1', content: JSON.stringify({ title, url: 'https://claude.ai/artifact/real_cli_1' }) }] },",
    '  });',
    '  await Bun.write(Bun.stdout, `${out}\\n`);',
    '}',
  ].join('\n');

  await writeFile(script, source, 'utf8');
  await chmod(script, 0o700);

  return { dir, script };
};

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

describe('claudeArtifactEnvironment', () => {
  test('enables CLAUDE_CODE_ARTIFACT, strips ANTHROPIC_API_KEY, and maps PI_CLAUDE_CODE_CONFIG_DIR', () => {
    expect(
      claudeArtifactEnvironment(
        {
          PATH: '/usr/bin',
          ANTHROPIC_API_KEY: 'sk-ant-secret',
          PI_CLAUDE_CODE_CONFIG_DIR: '/custom/claude',
          UNUSED: undefined,
        },
        'darwin',
      ),
    ).toEqual({
      PATH: '/usr/bin',
      PI_CLAUDE_CODE_CONFIG_DIR: '/custom/claude',
      CLAUDE_CONFIG_DIR: '/custom/claude',
      CLAUDE_CODE_ARTIFACT: '1',
    });

    expect(
      claudeArtifactEnvironment({ anthropic_api_key: 'sk-ant-win', Path: 'C:\\bin' }, 'win32'),
    ).toEqual({ Path: 'C:\\bin', CLAUDE_CODE_ARTIFACT: '1' });
  });
});

describe('buildClaudeArtifactArgs', () => {
  test('uses haiku and read-only scoped permissions for verbatim uploads', () => {
    const args = buildClaudeArtifactArgs({
      filename: 'artifact.html',
      stagedPath: '/private/tmp/visor-1/artifact.html',
      hasContent: true,
      hasInstructions: false,
      platform: 'darwin',
    });

    expect(args).toContain('--model');
    expect(args[args.indexOf('--model') + 1]).toBe('haiku');
    expect(args[args.indexOf('--tools') + 1]).toBe('Artifact,Read');
    expect(args[args.indexOf('--allowedTools') + 1]).toBe(
      'Artifact,Read(./artifact.html),Read(//private/tmp/visor-1/artifact.html)',
    );
    expect(args).toContain('--strict-mcp-config');
    expect(args).toContain('--no-chrome');
    expect(args).toContain('--no-session-persistence');
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('dontAsk');
    expect(args[args.indexOf('--permission-prompts') + 1]).toBe('none');
  });

  test('omits --model and scopes Write strictly to the staged file when instructions are provided', () => {
    const args = buildClaudeArtifactArgs({
      filename: 'artifact.md',
      stagedPath: '/private/tmp/visor-2/artifact.md',
      hasContent: false,
      hasInstructions: true,
      platform: 'linux',
    });

    expect(args).not.toContain('--model');
    expect(args[args.indexOf('--tools') + 1]).toBe('Artifact,Read,Write');
    expect(args[args.indexOf('--allowedTools') + 1]).toBe(
      'Artifact,Read(./artifact.md),Read(//private/tmp/visor-2/artifact.md),Write(./artifact.md),Write(//private/tmp/visor-2/artifact.md)',
    );
  });
});

describe('parseClaudeArtifactStream', () => {
  test('extracts artifact links from non-error Artifact tool results while ignoring Read/Write and failed calls', () => {
    const stdout = jsonLines(
      { type: 'system', subtype: 'init', tools: ['Artifact', 'ArtifactComments', 'Read'] },
      {
        type: 'assistant',
        message: {
          content: [
            { type: 'tool_use', id: 'read-1', name: 'Read', input: { file_path: 'artifact.html' } },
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
    );

    expect(parseClaudeArtifactStream(stdout, 'Fallback')).toEqual({
      artifact: {
        id: 'live_123',
        title: 'Release review',
        url: 'https://claude.ai/code/artifact/live_123',
      },
      initHasArtifact: true,
      isError: false,
      resultError: undefined,
    });
  });

  test('refuses assistant links when Artifact was never invoked, and reads fallback text when it was', () => {
    const hallucinated = jsonLines(
      { type: 'system', subtype: 'init', tools: ['Artifact'] },
      {
        type: 'assistant',
        message: { content: [{ type: 'text', text: 'https://claude.ai/artifact/fake99' }] },
      },
      { type: 'result', subtype: 'success', result: 'https://claude.ai/artifact/fake99' },
    );

    expect(parseClaudeArtifactStream(hallucinated, 'Title').artifact).toBeUndefined();

    const called = jsonLines(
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
    );

    expect(parseClaudeArtifactStream(called, 'Fallback').artifact).toEqual({
      id: 'real77',
      title: 'Canvas',
      url: 'https://claude.ai/artifact/real77',
    });
  });

  test('prefers the requested targetId when multiple artifact links appear', () => {
    const stdout = jsonLines({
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
    });

    expect(parseClaudeArtifactStream(stdout, 'Fallback', 'target1').artifact).toEqual({
      id: 'target1',
      title: 'Updated page',
      url: 'https://claude.ai/artifact/target1',
    });
  });
});

describe('publishClaudeArtifact', () => {
  test('stages content inside a private temp directory, strips API keys, and cleans up after running', async () => {
    let seenCwd = '';
    let seenFile = '';
    let seenMode = 0;
    let seenEnv: Record<string, string> = {};

    const artifact = await publishClaudeArtifact(
      {
        title: 'Status board',
        kind: 'html',
        content: '<h1>Live</h1>',
      },
      {
        env: () => ({ PATH: '/usr/bin', ANTHROPIC_API_KEY: 'sk-secret' }),
        status: async () => signedIn,
        run: async ({ cwd, env, stdin }) => {
          seenCwd = cwd;
          seenEnv = env;

          const staged = join(cwd, 'artifact.html');

          seenFile = await readFile(staged, 'utf8');
          seenMode = (await stat(staged)).mode & 0o777;
          expect(JSON.parse(stdin).message.content[0].text).toContain('<h1>Live</h1>');

          return {
            code: 0,
            stderr: '',
            stdout: jsonLines(
              { type: 'system', subtype: 'init', tools: ['Artifact', 'Read'] },
              {
                type: 'user',
                message: {
                  content: [
                    {
                      type: 'tool_result',
                      tool_use_id: 'a1',
                      content: JSON.stringify({
                        title: 'Status board',
                        url: 'https://claude.ai/code/artifact/board_1',
                      }),
                    },
                  ],
                },
              },
              { type: 'result', subtype: 'success' },
            ),
          };
        },
      },
    );

    expect(artifact).toEqual({
      id: 'board_1',
      title: 'Status board',
      url: 'https://claude.ai/code/artifact/board_1',
    });
    expect(seenFile).toBe('<h1>Live</h1>');
    expect(seenMode).toBe(0o600);
    expect(seenEnv.CLAUDE_CODE_ARTIFACT).toBe('1');
    expect(seenEnv.ANTHROPIC_API_KEY).toBeUndefined();
    expect(existsSync(seenCwd)).toBe(false);
  });

  test('reports install, login, missing tool, timeout, and CLI failures cleanly', async () => {
    await expect(
      publishClaudeArtifact(
        { title: 'T', kind: 'html', content: '<p>x</p>' },
        { status: async () => ({ available: false, loggedIn: false, subscription: false }) },
      ),
    ).rejects.toThrow('not installed');

    await expect(
      publishClaudeArtifact(
        { title: 'T', kind: 'html', content: '<p>x</p>' },
        {
          status: async () => ({
            available: true,
            loggedIn: false,
            subscription: false,
            command: '/bin/claude',
          }),
        },
      ),
    ).rejects.toThrow('claude auth login');

    await expect(
      publishClaudeArtifact(
        { title: 'T', kind: 'html', content: '<p>x</p>' },
        {
          status: async () => signedIn,
          run: async () => ({
            code: 0,
            stderr: '',
            stdout: jsonLines({ type: 'system', subtype: 'init', tools: ['Read'] }),
          }),
        },
      ),
    ).rejects.toThrow('did not expose the Artifact tool');

    await expect(
      publishClaudeArtifact(
        { title: 'T', kind: 'html', content: '<p>x</p>' },
        {
          status: async () => signedIn,
          run: async () => ({ code: 143, stderr: '', stdout: '', timedOut: true }),
        },
      ),
    ).rejects.toThrow('timed out');

    await expect(
      publishClaudeArtifact(
        { title: 'T', kind: 'html', content: '<p>x</p>' },
        {
          status: async () => signedIn,
          run: async () => ({
            code: 1,
            stderr: 'auth expired',
            stdout: jsonLines({
              type: 'result',
              subtype: 'error_during_execution',
              is_error: true,
              errors: ['quota exceeded'],
            }),
          }),
        },
      ),
    ).rejects.toThrow('quota exceeded');
  });

  test('runs the CLI subprocess, cleans up abort listeners, and aborts in flight', async () => {
    const { dir, script } = await writeFakeClaude();
    const status = async (): Promise<ClaudeStatus> => ({ ...signedIn, command: script });

    const okController = new AbortController();
    const okAdd = spyOn(okController.signal, 'addEventListener');
    const okRemove = spyOn(okController.signal, 'removeEventListener');

    const artifact = await publishClaudeArtifact(
      { title: 'Live CLI', kind: 'html', content: '<p>ok</p>', signal: okController.signal },
      { env: () => ({ FAKE_MODE: 'ok' }), status },
    );

    expect(artifact).toEqual({
      id: 'real_cli_1',
      title: 'Live CLI',
      url: 'https://claude.ai/artifact/real_cli_1',
    });
    expect(okAdd.mock.calls.filter(([event]) => event === 'abort')).toHaveLength(1);
    expect(okRemove.mock.calls.filter(([event]) => event === 'abort')).toHaveLength(1);

    const abortController = new AbortController();
    const abortAdd = spyOn(abortController.signal, 'addEventListener');
    const abortRemove = spyOn(abortController.signal, 'removeEventListener');
    const readyFile = join(dir, 'ready');
    const ready = waitForFile(dir, readyFile);

    const running = publishClaudeArtifact(
      { title: 'Abort me', kind: 'html', content: '<p>wait</p>', signal: abortController.signal },
      { env: () => ({ FAKE_MODE: 'hang', READY_FILE: readyFile }), status, timeoutMs: 10_000 },
    );

    try {
      await Promise.race([
        ready.promise,
        running.then(
          () => {
            throw new Error('Expected CLI command to wait for abort.');
          },
          (error: unknown) => {
            throw error;
          },
        ),
      ]);
    } finally {
      ready.close();
    }

    abortController.abort();
    await expect(running).rejects.toMatchObject({ name: 'AbortError' });
    expect(abortAdd.mock.calls.filter(([event]) => event === 'abort')).toHaveLength(1);
    expect(abortRemove.mock.calls.filter(([event]) => event === 'abort')).toHaveLength(1);

    const skippedReady = join(dir, 'skipped');

    await expect(
      publishClaudeArtifact(
        {
          title: 'Pre-aborted',
          kind: 'html',
          content: '<p>skip</p>',
          signal: abortController.signal,
        },
        { env: () => ({ FAKE_MODE: 'hang', READY_FILE: skippedReady }), status },
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(existsSync(skippedReady)).toBe(false);
  });

  test('terminates the CLI subprocess on timeout and caps stdout to the trailing window', async () => {
    const { script } = await writeFakeClaude();
    const status = async (): Promise<ClaudeStatus> => ({ ...signedIn, command: script });

    await expect(
      publishClaudeArtifact(
        { title: 'Slow', kind: 'html', content: '<p>slow</p>' },
        { env: () => ({ FAKE_MODE: 'hang' }), status, timeoutMs: 100 },
      ),
    ).rejects.toThrow('timed out');

    const capped = await publishClaudeArtifact(
      { title: 'Large output', kind: 'html', content: '<p>big</p>', artifactId: 'dropped1' },
      { env: () => ({ FAKE_MODE: 'cap' }), status },
    );

    expect(capped).toEqual({
      id: 'kept2',
      title: 'Kept',
      url: 'https://claude.ai/artifact/kept2',
    });
  });
});
