import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

import type { TerminalChatAgentState } from '@visor/shared/terminal/terminal-chat';
import { LooseTextSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { looseRecord, parseJsonLines, sanitizeSessionId } from '../normalize';
import { claudeSessionDirectory } from './claude-files';
import { metaByModification } from './shared';
import type { TranscriptCandidate, TranscriptWorkflow } from './types';

const MAX_RUNS = 5;
const RUN_ID = /^wf_[\w-]+$/;
const SCRIPT_NAME = /^(.+)-(wf_[\w-]+)\.js$/;

const JournalEntrySchema = z.object({
  type: LooseTextSchema,
  agentId: LooseTextSchema,
  label: LooseTextSchema,
  phase: LooseTextSchema,
});

const RunRecordSchema = looseRecord({ status: LooseTextSchema });

type RunAgent = { id: string; name: string; phase: string; state: TerminalChatAgentState };

const JOURNAL_STATES: Partial<Record<string, TerminalChatAgentState>> = {
  started: 'running',
  result: 'done',
  failed: 'failed',
};

const RUN_STATES: Partial<Record<string, TerminalChatAgentState>> = {
  completed: 'done',
  failed: 'failed',
};

const readJournal = metaByModification(async (path: string) => {
  const agents = new Map<string, RunAgent>();

  for (const entry of parseJsonLines(await readFile(path, 'utf8'), JournalEntrySchema)) {
    const id = sanitizeSessionId(entry.agentId);
    const state = JOURNAL_STATES[entry.type];

    if (!id || !state) continue;

    const known = agents.get(id);

    agents.set(id, {
      id,
      name: entry.label || known?.name || 'Agent',
      phase: entry.phase || known?.phase || '',
      state,
    });
  }

  return [...agents.values()];
});

const readRecord = metaByModification(
  async (path: string) => RunRecordSchema.parse(JSON.parse(await readFile(path, 'utf8'))).status,
);

const modified = async (path: string) => (await stat(path).catch(() => undefined))?.mtimeMs;

const names = (directory: string) => readdir(directory).catch((): string[] => []);

type Run = { id: string; directory: string; journal: string; updatedAt: number };

// oxlint-disable-next-line visor/comments -- how Claude Code records a run
// Claude Code writes a run's record only when it ends, and one cut off with its process never gets it.
const stateOf = async (run: Run, record: string, processStartedAt: number) => {
  const endedAt = await modified(record);

  if (endedAt !== undefined && endedAt >= run.updatedAt) {
    return RUN_STATES[await readRecord(record, endedAt)] ?? 'stopped';
  }

  return run.updatedAt >= processStartedAt ? 'running' : 'stopped';
};

export const listClaudeWorkflows = async (
  session: TranscriptCandidate,
  processStartedAt: number,
): Promise<{ workflows: TranscriptWorkflow[]; watchPaths: string[] }> => {
  const own = claudeSessionDirectory(session);
  const root = join(own, 'subagents', 'workflows');
  const records = join(own, 'workflows');

  const [ids, scripts] = await Promise.all([names(root), names(join(records, 'scripts'))]);

  const titles = new Map(
    scripts.map((file) => SCRIPT_NAME.exec(file)).map((m) => [m?.[2], m?.[1]]),
  );

  const found = await Promise.all(
    ids
      .filter((id) => RUN_ID.test(id))
      .map(async (id): Promise<Run | undefined> => {
        const directory = join(root, id);
        const journal = join(directory, 'journal.jsonl');
        const updatedAt = await modified(journal);

        return updatedAt === undefined ? undefined : { id, directory, journal, updatedAt };
      }),
  );

  const runs = found
    .filter((run) => run !== undefined)
    .toSorted((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_RUNS);

  const workflows = await Promise.all(
    runs.map(async (run): Promise<TranscriptWorkflow> => {
      const [agents, state] = await Promise.all([
        readJournal(run.journal, run.updatedAt),
        stateOf(run, join(records, `${run.id}.json`), processStartedAt),
      ]);

      return {
        id: run.id,
        name: titles.get(run.id) ?? 'Workflow',
        state,
        agents: agents.map(({ id, name, phase, state: reached }) => ({
          id,
          filePath: join(run.directory, `agent-${id}.jsonl`),
          updatedAt: run.updatedAt,
          name,
          ...(phase ? { description: phase } : {}),
          state: state === 'running' || reached !== 'running' ? reached : 'stopped',
        })),
      };
    }),
  );

  return {
    workflows,
    watchPaths: [
      root,
      records,
      ...runs
        .filter((_run, index) => workflows[index]?.state === 'running')
        .map((run) => run.journal),
    ],
  };
};
