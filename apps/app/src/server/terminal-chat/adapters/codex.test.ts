import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { codexAdapter, parseCodexTranscript } from './codex';

const jsonl = (...entries: object[]) =>
  `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`;

describe('parseCodexTranscript', () => {
  test('parses response_item and event_msg entries, deduplicating mirrored messages', () => {
    const raw = jsonl(
      { type: 'session_meta', payload: { id: 'codex-1', cwd: '/work/visor', model: 'o3' } },
      {
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: 'Check status' }],
        },
      },
      { type: 'event_msg', payload: { type: 'user_message', message: 'Check status' } },
      {
        type: 'response_item',
        payload: {
          type: 'reasoning',
          summary: [{ type: 'summary_text', text: 'Running git status' }],
        },
      },
      {
        type: 'response_item',
        payload: {
          type: 'function_call',
          call_id: 'call-1',
          name: 'exec_command',
          arguments: '{"cmd":"git status"}',
        },
      },
      {
        type: 'response_item',
        payload: { type: 'function_call_output', call_id: 'call-1', output: 'clean tree' },
      },
      {
        type: 'response_item',
        payload: {
          type: 'custom_tool_call',
          call_id: 'call-2',
          name: 'apply_patch',
          input: '*** Begin Patch',
        },
      },
      { type: 'event_msg', payload: { type: 'agent_message', message: 'Tree is clean.' } },
    );

    const parsed = parseCodexTranscript(raw, 60);

    expect(parsed.model).toBe('o3');
    expect(parsed.thinking).toBe('Running git status');
    expect(parsed.messages.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(parsed.messages).toEqual([
      { id: 'codex-1', role: 'user', text: 'Check status' },
      {
        id: 'codex-4',
        role: 'tool',
        text: '',
        toolName: 'bash',
        toolCallId: 'call-1',
        toolPhase: 'call',
        toolArguments: '{"cmd":"git status","command":"git status"}',
      },
      {
        id: 'codex-5',
        role: 'tool',
        text: '[{"type":"text","text":"clean tree"}]',
        toolName: 'bash',
        toolCallId: 'call-1',
        toolPhase: 'result',
      },
      {
        id: 'codex-6',
        role: 'tool',
        text: '',
        toolName: 'edit',
        toolCallId: 'call-2',
        toolPhase: 'call',
        toolArguments: '*** Begin Patch',
      },
      { id: 'codex-7', role: 'assistant', text: 'Tree is clean.' },
    ]);
    expect(parsed.tools).toEqual([
      { id: 'call-2', name: 'edit', arguments: '*** Begin Patch', output: '' },
    ]);
  });
});

describe('codexAdapter.discover', () => {
  test('walks dated rollout files and matches session_meta cwd', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-codex-'));

    try {
      const dayDir = join(home, '.codex', 'sessions', '2026', '11', '26');

      await mkdir(dayDir, { recursive: true });
      await writeFile(
        join(dayDir, 'rollout-2026-11-26-a.jsonl'),
        jsonl(
          { type: 'session_meta', payload: { id: 'cx-match', cwd: '/work/visor' } },
          { type: 'event_msg', payload: { type: 'user_message', message: 'Build wave 1' } },
        ),
      );
      await writeFile(
        join(dayDir, 'rollout-2026-11-26-b.jsonl'),
        jsonl({ type: 'session_meta', payload: { id: 'cx-other', cwd: '/work/other' } }),
      );

      const found = await codexAdapter.discover('/work/visor', home);

      expect(found.map((c) => c.id)).toEqual(['cx-match']);
      expect(found[0]?.title).toBe('Build wave 1');
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});
