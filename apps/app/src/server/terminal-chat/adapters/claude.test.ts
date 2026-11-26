import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { claudeAdapter, parseClaudeTranscript } from './claude';

const jsonl = (...entries: object[]) =>
  `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`;

describe('parseClaudeTranscript', () => {
  test('parses user, assistant, thinking, tool calls, tool results, and open live tools while skipping sidechains', () => {
    const raw = jsonl(
      {
        uuid: 'u1',
        type: 'user',
        cwd: '/work/visor',
        message: { role: 'user', content: 'Inspect package.json' },
      },
      {
        uuid: 's1',
        type: 'assistant',
        isSidechain: true,
        message: { role: 'assistant', content: [{ type: 'text', text: 'Sidechain note' }] },
      },
      {
        uuid: 'a1',
        type: 'assistant',
        message: {
          role: 'assistant',
          model: 'claude-sonnet-4-5',
          content: [
            { type: 'thinking', thinking: 'Reading package.json first' },
            { type: 'text', text: 'Let me check that file.' },
            { type: 'tool_use', id: 'tu-1', name: 'Read', input: { file_path: 'package.json' } },
          ],
        },
      },
      {
        uuid: 'u2',
        type: 'user',
        message: {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: 'tu-1', content: '{"name":"visor"}' }],
        },
      },
      {
        uuid: 'a2',
        type: 'assistant',
        message: {
          role: 'assistant',
          content: [{ type: 'tool_use', id: 'tu-2', name: 'Bash', input: { command: 'bun test' } }],
        },
      },
    );

    const parsed = parseClaudeTranscript(raw, 60);

    expect(parsed.model).toBe('claude-sonnet-4-5');
    expect(parsed.thinking).toBe('Reading package.json first');
    expect(parsed.hasEarlier).toBe(false);
    expect(parsed.messages).toEqual([
      { id: 'u1', role: 'user', text: 'Inspect package.json' },
      { id: 'a1:text:1', role: 'assistant', text: 'Let me check that file.' },
      {
        id: 'a1:call:2',
        role: 'tool',
        text: '',
        toolName: 'read',
        toolCallId: 'tu-1',
        toolPhase: 'call',
        toolArguments: '{"file_path":"package.json"}',
      },
      {
        id: 'u2:res:0',
        role: 'tool',
        text: '[{"type":"text","text":"{\\"name\\":\\"visor\\"}"}]',
        toolName: 'read',
        toolCallId: 'tu-1',
        toolPhase: 'result',
      },
      {
        id: 'a2:call:0',
        role: 'tool',
        text: '',
        toolName: 'bash',
        toolCallId: 'tu-2',
        toolPhase: 'call',
        toolArguments: '{"command":"bun test"}',
      },
    ]);
    expect(parsed.tools).toEqual([
      { id: 'tu-2', name: 'bash', arguments: '{"command":"bun test"}', output: '' },
    ]);
  });

  test('caps messages to limit and sets hasEarlier', () => {
    const raw = jsonl(
      { uuid: 'u1', type: 'user', message: { content: 'one' } },
      { uuid: 'u2', type: 'user', message: { content: 'two' } },
      { uuid: 'u3', type: 'user', message: { content: 'three' } },
    );

    const parsed = parseClaudeTranscript(raw, 2);

    expect(parsed.hasEarlier).toBe(true);
    expect(parsed.messages.map((m) => m.text)).toEqual(['two', 'three']);
  });

  test('strips harness XML wrappers and exposes open AskUserQuestion calls', () => {
    const raw = jsonl(
      {
        uuid: 'u1',
        type: 'user',
        message: {
          role: 'user',
          content: '<system-reminder>internal</system-reminder>\nDeploy now',
        },
      },
      {
        uuid: 'a1',
        type: 'assistant',
        message: {
          role: 'assistant',
          content: [
            {
              type: 'tool_use',
              id: 'ask-1',
              name: 'AskUserQuestion',
              input: {
                questions: [
                  {
                    header: 'Target',
                    question: 'Deploy where?',
                    multiSelect: true,
                    options: [
                      { label: 'cake', description: 'Linux server' },
                      { label: 'iPhone', description: 'iOS app' },
                    ],
                  },
                ],
              },
            },
          ],
        },
      },
    );

    const parsed = parseClaudeTranscript(raw, 60);

    expect(parsed.messages[0]?.text).toBe('Deploy now');
    expect(parsed.tools).toEqual([]);
    expect(parsed.question).toEqual({
      id: 'ask-1',
      submitMode: 'tui-menu',
      questions: [
        {
          header: 'Target',
          question: 'Deploy where?',
          multiSelect: true,
          options: [
            { label: 'cake', description: 'Linux server' },
            { label: 'iPhone', description: 'iOS app' },
          ],
        },
      ],
    });
  });
});

describe('claudeAdapter.discover', () => {
  test('matches encoded project folder, falls back to entry cwd, and skips symlinks', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-claude-'));

    try {
      const encodedDir = join(home, '.claude', 'projects', '-work-my-app');
      const altDir = join(home, '.claude', 'projects', 'custom-folder');

      await mkdir(encodedDir, { recursive: true });
      await mkdir(altDir, { recursive: true });

      const directFile = join(encodedDir, 'session-a.jsonl');
      const altFile = join(altDir, 'session-b.jsonl');
      const outside = join(home, 'secret.jsonl');

      await writeFile(
        directFile,
        jsonl({ type: 'user', cwd: '/work/my.app', message: { content: 'Fix login bug' } }),
      );
      await writeFile(
        altFile,
        jsonl({ type: 'user', cwd: '/other/repo', message: { content: 'Other repo' } }),
      );
      await writeFile(outside, jsonl({ type: 'user', message: { content: 'secret' } }));
      await symlink(outside, join(encodedDir, 'linked.jsonl'));

      const direct = await claudeAdapter.discover('/work/my.app', home);

      expect(direct.map((c) => c.id)).toEqual(['session-a']);
      expect(direct[0]?.title).toBe('Fix login bug');

      const fallback = await claudeAdapter.discover('/other/repo', home);

      expect(fallback.map((c) => c.id)).toEqual(['session-b']);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});
