import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { antigravityAdapter, parseAntigravityTranscript } from './antigravity';

const jsonl = (...entries: object[]) =>
  `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`;

describe('parseAntigravityTranscript', () => {
  test('parses USER_INPUT and PLANNER_RESPONSE entries with thinking, model, and normalized tool calls', () => {
    const raw = jsonl(
      { type: 'USER_INPUT', content: 'Find the config file', cwd: '/work/visor' },
      {
        type: 'PLANNER_RESPONSE',
        model: 'gemini-2.5-pro',
        thinking: 'Searching workspace for config',
        response: 'Searching now.',
        tool_calls: [
          { id: 'ag-1', name: 'find_by_name', args: { pattern: '*.json' } },
          { id: 'ag-2', name: 'mcp__visor__todo_list', args: {} },
        ],
      },
      { type: 'TOOL_RESULT', tool_call_id: 'ag-1', output: 'package.json' },
    );

    const parsed = parseAntigravityTranscript(raw, 60);

    expect(parsed.model).toBe('gemini-2.5-pro');
    expect(parsed.thinking).toBe('Searching workspace for config');
    expect(parsed.messages).toEqual([
      { id: 'agy-0', role: 'user', text: 'Find the config file' },
      { id: 'agy-1:text', role: 'assistant', text: 'Searching now.' },
      {
        id: 'agy-1:call:0',
        role: 'tool',
        text: '',
        toolName: 'find_files',
        toolCallId: 'ag-1',
        toolPhase: 'call',
        toolArguments: '{"pattern":"*.json"}',
      },
      {
        id: 'agy-1:call:1',
        role: 'tool',
        text: '',
        toolName: 'mcp__visor__todo_list',
        toolCallId: 'ag-2',
        toolPhase: 'call',
        toolArguments: '{}',
      },
      {
        id: 'agy-2',
        role: 'tool',
        text: '[{"type":"text","text":"package.json"}]',
        toolName: 'find_files',
        toolCallId: 'ag-1',
        toolPhase: 'result',
      },
    ]);
    expect(parsed.tools).toEqual([
      { id: 'ag-2', name: 'mcp__visor__todo_list', arguments: '{}', output: '' },
    ]);
  });
});

describe('antigravityAdapter.discover', () => {
  test('prefers matching workspace cwd and falls back to recent sessions when unmatched', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-agy-'));

    try {
      const convA = join(
        home,
        '.gemini',
        'antigravity-cli',
        'brain',
        'conv-a',
        '.system_generated',
        'logs',
      );

      const convB = join(
        home,
        '.gemini',
        'antigravity-cli',
        'brain',
        'conv-b',
        '.system_generated',
        'logs',
      );

      await mkdir(convA, { recursive: true });
      await mkdir(convB, { recursive: true });
      await writeFile(
        join(convA, 'transcript.jsonl'),
        jsonl({ type: 'USER_INPUT', cwd: '/work/visor', content: 'Workspace A' }),
      );
      await writeFile(
        join(convB, 'transcript.jsonl'),
        jsonl({ type: 'USER_INPUT', cwd: '/work/other', content: 'Workspace B' }),
      );

      const matched = await antigravityAdapter.discover('/work/visor', home);

      expect(matched.map((c) => c.id)).toEqual(['conv-a']);

      const fallback = await antigravityAdapter.discover('/work/unseen', home);

      expect(fallback.map((c) => c.id).sort()).toEqual(['conv-a', 'conv-b']);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});
