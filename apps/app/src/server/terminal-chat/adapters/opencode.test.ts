import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { TerminalChatSnapshot } from '@visor/shared/terminal/terminal-chat';
import { eventually } from '@visor/testing/eventually.fixture';

import { createSessionMatcher } from '../match';
import { createTerminalChatService } from '../service';
import { opencodeAdapter, parseOpenCodeModelState } from './opencode';

const createOpenCodeDb = async (home: string) => {
  const dir = join(home, '.local', 'share', 'opencode');

  await mkdir(dir, { recursive: true });

  const dbPath = join(dir, 'opencode.db');
  const db = new Database(dbPath);

  db.run('PRAGMA journal_mode = WAL');
  db.run(`CREATE TABLE session (
    id text PRIMARY KEY,
    parent_id text,
    directory text NOT NULL,
    title text,
    time_created integer NOT NULL,
    time_updated integer NOT NULL,
    time_archived integer
  )`);
  db.run(`CREATE TABLE message (
    id text PRIMARY KEY,
    session_id text NOT NULL,
    time_created integer NOT NULL,
    data text NOT NULL
  )`);
  db.run(`CREATE TABLE part (
    id text PRIMARY KEY,
    message_id text NOT NULL,
    session_id text NOT NULL,
    time_created integer NOT NULL,
    data text NOT NULL
  )`);

  type Session = {
    title: string;
    created: number;
    updated?: number;
    directory?: string;
    parent?: string;
    archived?: number;
  };

  const session = (
    id: string,
    {
      title,
      created,
      updated = created + 100,
      directory = '/work/visor',
      parent,
      archived,
    }: Session,
  ) =>
    db.run('INSERT INTO session VALUES (?, ?, ?, ?, ?, ?, ?)', [
      id,
      parent ?? null,
      directory,
      title,
      created,
      updated,
      archived ?? null,
    ]);

  const message = (id: string, sessionId: string, at: number, data: object) =>
    db.run('INSERT INTO message VALUES (?, ?, ?, ?)', [id, sessionId, at, JSON.stringify(data)]);

  const part = (id: string, messageId: string, sessionId: string, at: number, data: object) =>
    db.run('INSERT INTO part VALUES (?, ?, ?, ?, ?)', [
      id,
      messageId,
      sessionId,
      at,
      JSON.stringify(data),
    ]);

  return { db, dbPath, session, message, part };
};

describe('opencodeAdapter', () => {
  test('discovers top-level unarchived sessions matching cwd and parses messages, tools, thinking, and errors', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-opencode-'));

    try {
      const { db, session, message, part } = await createOpenCodeDb(home);

      try {
        session('ses_main', { title: 'Fix chat errors', created: 1000, updated: 5000 });
        session('ses_child', {
          parent: 'ses_main',
          title: 'Subagent task',
          created: 1100,
          updated: 6000,
        });
        session('ses_archived', {
          title: 'Archived',
          created: 1200,
          updated: 7000,
          archived: 7000,
        });
        session('ses_other', {
          directory: '/work/other',
          title: 'Other repo',
          created: 1300,
          updated: 8000,
        });

        message('msg_1', 'ses_main', 2000, {
          role: 'user',
          model: { providerID: 'openai', modelID: 'gpt-5.4' },
        });
        part('prt_1', 'msg_1', 'ses_main', 2001, { type: 'text', text: 'Inspect package.json' });

        message('msg_2', 'ses_main', 3000, {
          role: 'assistant',
          providerID: 'openai',
          modelID: 'gpt-5.4',
          tokens: { input: 1200, cache: { read: 800, write: 0 } },
        });
        part('prt_2', 'msg_2', 'ses_main', 3001, {
          type: 'reasoning',
          text: 'Checking package.json',
        });
        part('prt_3', 'msg_2', 'ses_main', 3002, {
          type: 'tool',
          callID: 'call_1',
          tool: 'read',
          state: {
            status: 'completed',
            input: { filePath: 'package.json' },
            output: '{"name":"visor"}',
          },
        });
        part('prt_4', 'msg_2', 'ses_main', 3003, {
          type: 'tool',
          callID: 'call_2',
          tool: 'glob',
          state: { status: 'running', input: { pattern: '*.ts' } },
        });
        part('prt_5', 'msg_2', 'ses_main', 3004, { type: 'text', text: 'Checked it.' });

        message('msg_3', 'ses_main', 4000, {
          role: 'assistant',
          providerID: 'openai',
          modelID: 'gpt-5.4',
          error: {
            name: 'APIError',
            data: { message: 'Quota exceeded for this model.' },
          },
        });
        message('msg_4', 'ses_main', 4500, {
          role: 'assistant',
          providerID: 'openai',
          modelID: 'gpt-5.4',
          error: { name: 'MessageAbortedError', data: { message: 'The operation was aborted.' } },
        });

        const discovered = await opencodeAdapter.discover('/work/visor', { HOME: home });

        expect(discovered.map((c) => c.id)).toEqual(['ses_main']);
        expect(discovered[0]?.title).toBe('Fix chat errors');

        const parsed = await opencodeAdapter.readSession('ses_main', { HOME: home }, 60);

        expect(parsed.model).toBe('openai/gpt-5.4');
        expect(parsed.contextTokens).toBe(2000);
        expect(parsed.tools).toEqual([
          {
            id: 'call_2',
            name: 'find_files',
            arguments: '{"pattern":"*.ts","query":"*.ts"}',
            output: '',
          },
        ]);
        expect(parsed.messages).toEqual([
          { id: 'msg_1', role: 'user', text: 'Inspect package.json' },
          { id: 'prt_2', role: 'assistant', text: '', thinking: 'Checking package.json' },
          {
            id: 'prt_3:call',
            role: 'tool',
            text: '',
            toolName: 'read',
            toolCallId: 'call_1',
            toolPhase: 'call',
            toolArguments: '{"filePath":"package.json","path":"package.json"}',
          },
          {
            id: 'prt_3:res',
            role: 'tool',
            text: '[{"type":"text","text":"{\\"name\\":\\"visor\\"}"}]',
            toolName: 'read',
            toolCallId: 'call_1',
            toolPhase: 'result',
          },
          {
            id: 'prt_4:call',
            role: 'tool',
            text: '',
            toolName: 'find_files',
            toolCallId: 'call_2',
            toolPhase: 'call',
            toolArguments: '{"pattern":"*.ts","query":"*.ts"}',
          },
          { id: 'prt_5', role: 'assistant', text: 'Checked it.' },
          {
            id: 'msg_3:error',
            role: 'system',
            text: 'Quota exceeded for this model.',
            error: true,
          },
          { id: 'msg_4:aborted', role: 'system', text: 'The operation was aborted.' },
        ]);
      } finally {
        db.close();
      }
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test("asks a pending question tool in OpenCode's form, multi-select from its multiple flag", async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-opencode-ask-'));

    try {
      const { db, session, message, part } = await createOpenCodeDb(home);

      try {
        session('ses_ask', { title: 'Pick agents', created: 1000, updated: 2000 });
        message('msg_ask', 'ses_ask', 2000, {
          role: 'assistant',
          providerID: 'openai',
          modelID: 'gpt-5.4',
        });
        part('prt_ask', 'msg_ask', 'ses_ask', 2001, {
          type: 'tool',
          callID: 'call_ask',
          tool: 'question',
          state: {
            status: 'running',
            input: {
              questions: [
                {
                  header: 'Agents',
                  question: 'Which agents should run?',
                  multiple: true,
                  options: [{ label: 'Build' }, { label: 'Plan' }],
                },
              ],
            },
          },
        });

        const parsed = await opencodeAdapter.readSession('ses_ask', { HOME: home }, 60);

        expect(parsed.question).toEqual({
          id: 'call_ask',
          submitMode: 'tui-form',
          questions: [
            {
              header: 'Agents',
              question: 'Which agents should run?',
              multiSelect: true,
              options: [{ label: 'Build' }, { label: 'Plan' }],
            },
          ],
        });
      } finally {
        db.close();
      }
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  test('streams live WAL errors and model.json changes and matches sessions without open-file hijacking', async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-opencode-live-'));

    try {
      const { db, dbPath, session, message, part } = await createOpenCodeDb(home);
      const stateDir = join(home, '.local', 'state', 'opencode');
      const modelStatePath = join(stateDir, 'model.json');

      await mkdir(stateDir, { recursive: true });

      const messageTime = Date.now() - 60_000;

      await writeFile(
        modelStatePath,
        JSON.stringify({
          recent: [{ providerID: 'openai', modelID: 'gpt-5.4' }],
          favorite: [{ providerID: 'github-copilot', modelID: 'claude-opus-5.5' }],
        }),
      );

      const oldTime = new Date(messageTime - 10_000);

      await utimes(modelStatePath, oldTime, oldTime);

      expect(
        parseOpenCodeModelState(
          JSON.stringify({
            recent: [{ providerID: 'openai', modelID: 'gpt-5.4' }],
            favorite: [
              { providerID: 'openai', modelID: 'gpt-5.4' },
              { providerID: 'github-copilot', modelID: 'claude-opus-5.5' },
            ],
          }),
        ),
      ).toEqual([
        { id: 'openai/gpt-5.4', label: 'gpt-5.4' },
        { id: 'github-copilot/claude-opus-5.5', label: 'claude-opus-5.5' },
      ]);

      session('ses_old', {
        title: 'Old session',
        created: messageTime - 20_000,
        updated: messageTime,
      });
      message('m1', 'ses_old', messageTime, {
        role: 'assistant',
        providerID: 'openai',
        modelID: 'gpt-5.4',
      });
      part('p1', 'm1', 'ses_old', messageTime, {
        type: 'text',
        text: 'Completed OpenCode migration across every terminal adapter cleanly.',
      });

      const launchedAfterEverySession = 'Thu Jan  1 00:00:00 2099 opencode';

      const matcher = createSessionMatcher({
        openFiles: async () => [dbPath],
        processLaunch: async () => launchedAfterEverySession,
      });

      const waiting = await matcher.resolve({
        paneKey: 'pane-oc-fresh',
        adapter: opencodeAdapter,
        cwd: '/work/visor',
        env: { HOME: home },
        pid: 700,
        readScreen: () => 'Welcome to OpenCode',
      });

      expect(waiting.state).toBe('waiting');

      const matched = await matcher.resolve({
        paneKey: 'pane-oc-resumed',
        adapter: opencodeAdapter,
        cwd: '/work/visor',
        env: { HOME: home },
        pid: 701,
        readScreen: () => 'Completed OpenCode migration across every terminal adapter cleanly.',
      });

      expect(matched.state).toBe('ready');
      expect(matched.selected?.id).toBe('ses_old');

      const service = createTerminalChatService({
        env: { HOME: home },
        debounceMs: 20,
        pollMs: 50,
        models: {
          runOpenCodeModels: async () => 'openai/gpt-5.4\ngithub-copilot/claude-opus-5.5\n',
        },
      });

      const snapshots: TerminalChatSnapshot[] = [];

      const stop = service.followPane(
        {
          paneKey: 'rex:s:oc',
          program: 'opencode',
          cwd: '/work/visor',
          status: () => 'idle',
        },
        (snapshot) => snapshots.push(snapshot),
      );

      try {
        await eventually(() => snapshots.at(-1)?.model === 'openai/gpt-5.4');

        message('m2', 'ses_old', messageTime + 1000, {
          role: 'assistant',
          providerID: 'openai',
          modelID: 'gpt-5.4',
          error: {
            name: 'ContextOverflowError',
            data: { message: 'Input exceeds context window' },
          },
        });

        await eventually(() =>
          Boolean(
            snapshots
              .at(-1)
              ?.messages.some(
                (msg) =>
                  msg.role === 'system' &&
                  msg.error === true &&
                  msg.text.includes('Input exceeds context window'),
              ),
          ),
        );

        // `/models` updates ~/.local/state/opencode/model.json immediately.
        await writeFile(
          modelStatePath,
          JSON.stringify({
            recent: [{ providerID: 'github-copilot', modelID: 'claude-opus-5.5' }],
          }),
        );

        await eventually(() => snapshots.at(-1)?.model === 'github-copilot/claude-opus-5.5');
      } finally {
        stop();
        db.close();
      }
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});

describe('OpenCode subagents', () => {
  test("lists a session's child sessions as its subagents, working until a reply ends the turn", async () => {
    const home = await mkdtemp(join(tmpdir(), 'visor-opencode-agents-'));

    try {
      const { db, session, message } = await createOpenCodeDb(home);

      try {
        session('ses_main', { title: 'Fix the build', created: 1000 });
        session('ses_explore', {
          parent: 'ses_main',
          title: 'Find the failing test (@explore subagent)',
          created: 1100,
        });
        session('ses_review', {
          parent: 'ses_main',
          title: 'Review the fix (@reviewer subagent)',
          created: 1200,
        });
        session('ses_other', {
          parent: 'ses_elsewhere',
          title: 'Not this one (@explore subagent)',
          created: 1300,
        });
        message('m1', 'ses_explore', 1110, { role: 'user', agent: 'explore' });
        message('m2', 'ses_explore', 1120, {
          role: 'assistant',
          agent: 'explore',
          finish: 'stop',
          time: { created: 1120, completed: 1150 },
        });
        message('m3', 'ses_review', 1210, { role: 'user', agent: 'reviewer' });
        message('m4', 'ses_review', 1220, {
          role: 'assistant',
          agent: 'reviewer',
          finish: 'tool-calls',
          time: { created: 1220, completed: 1230 },
        });
      } finally {
        db.close();
      }

      const [main] = await opencodeAdapter.discover('/work/visor', { HOME: home });
      const listing = main ? await opencodeAdapter.subagents?.(main, { HOME: home }) : undefined;

      expect(main?.id).toBe('ses_main');
      expect(
        listing?.agents
          .map(({ id, name, description, state }) => ({ id, name, description, state }))
          .toSorted((a, b) => a.id.localeCompare(b.id)),
      ).toEqual([
        { id: 'ses_explore', name: 'explore', description: 'Find the failing test', state: 'done' },
        { id: 'ses_review', name: 'reviewer', description: 'Review the fix', state: 'running' },
      ]);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});
