import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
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
});
