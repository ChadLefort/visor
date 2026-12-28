import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { LooseTextSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { claudeDirectory } from '~/server/runtime/home';

import { looseRecord, normalizeCwd, parseJsonLines, sanitizeSessionId } from '../normalize';
import { readBoundedTail } from '../safe-fs';
import type { TranscriptCandidate } from './types';

export const claudeRoot = (env: NodeJS.ProcessEnv) => join(claudeDirectory(env), 'projects');

export const encodeClaudeDirectory = (cwd: string) =>
  normalizeCwd(cwd).replaceAll(/[^a-zA-Z0-9]/g, '-');

export const claudeSettingsPath = (env: NodeJS.ProcessEnv) =>
  join(claudeDirectory(env), 'settings.json');

// oxlint-disable-next-line visor/comments -- where Claude Code writes
/** Claude Code keeps what a session's subagents and workflows write in a directory named for it, beside its transcript. */
export const claudeSessionDirectory = (session: TranscriptCandidate) =>
  join(dirname(session.filePath), session.id);

const ProcessSchema = looseRecord({
  pid: z.optional(z.unknown()),
  sessionId: LooseTextSchema,
  cwd: LooseTextSchema,
  startedAt: z.catch(z.number(), 0),
});

const processesDirectory = (env: NodeJS.ProcessEnv) => join(claudeDirectory(env), 'sessions');

const readProcess = async (file: string) => {
  try {
    const { pid, sessionId, ...entry } = ProcessSchema.parse(
      JSON.parse(await readFile(file, 'utf8')),
    );

    return { ...entry, pid, sessionId: sanitizeSessionId(sessionId) };
  } catch {
    return undefined;
  }
};

const processOf = async (sessionId: string, env: NodeJS.ProcessEnv) => {
  const directory = processesDirectory(env);
  const names = await readdir(directory).catch((): string[] => []);

  const processes = await Promise.all(
    names
      .filter((name) => name.endsWith('.json'))
      .map((name) => readProcess(join(directory, name))),
  );

  return processes.find((entry) => entry?.sessionId === sessionId);
};

const ContinuationSchema = looseRecord({
  type: LooseTextSchema,
  continuedInSessionId: LooseTextSchema,
});

const TURN_OR_CONTINUATION = new Set(['user', 'assistant', 'continued-in']);
const CONTINUATION_TAIL_BYTES = 64 * 1024;

const continuationOf = async (directory: string, sessionId: string) => {
  const tail = await readBoundedTail(
    join(directory, `${sessionId}.jsonl`),
    CONTINUATION_TAIL_BYTES,
  ).catch(() => undefined);

  const last = parseJsonLines(tail?.text ?? '', ContinuationSchema).findLast(({ type }) =>
    TURN_OR_CONTINUATION.has(type),
  );

  return last?.type === 'continued-in' ? sanitizeSessionId(last.continuedInSessionId) : undefined;
};

// oxlint-disable-next-line visor/comments -- what Claude Code writes when a session moves to the background
// Moved to the background, a session goes on under another id in a process of its own. The terminal's
// process keeps naming the old one, whose transcript ends on a `continued-in` entry with the new id.
const latestSession = async (directory: string, sessionId: string) => {
  const been = new Set([sessionId]);
  let latest = sessionId;

  for (;;) {
    const next = await continuationOf(directory, latest);

    if (!next || been.has(next)) return latest;

    been.add(next);
    latest = next;
  }
};

// oxlint-disable-next-line visor/comments -- what Claude Code records of its processes
// Claude Code names the session each running process is in at `sessions/<pid>.json` from launch,
// before that session writes its transcript.
export const claudeProcess = async (pid: number, env: NodeJS.ProcessEnv) => {
  const own = await readProcess(join(processesDirectory(env), `${pid}.json`));

  if (own?.pid !== pid) return undefined;

  const { sessionId, startedAt } = own;

  if (!sessionId) return { sessionId, startedAt };

  const latest = await latestSession(
    join(claudeRoot(env), encodeClaudeDirectory(own.cwd)),
    sessionId,
  );

  if (latest === sessionId) return { sessionId, startedAt };

  return {
    sessionId: latest,
    startedAt: (await processOf(latest, env))?.startedAt ?? startedAt,
  };
};
