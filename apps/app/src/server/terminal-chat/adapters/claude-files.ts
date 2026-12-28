import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { LooseTextSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { claudeDirectory } from '~/server/runtime/home';

import { looseRecord, sanitizeSessionId } from '../normalize';
import type { TranscriptCandidate } from './types';

export const claudeRoot = (env: NodeJS.ProcessEnv) => join(claudeDirectory(env), 'projects');

export const claudeSettingsPath = (env: NodeJS.ProcessEnv) =>
  join(claudeDirectory(env), 'settings.json');

// oxlint-disable-next-line visor/comments -- where Claude Code writes
/** Claude Code keeps what a session's subagents and workflows write in a directory named for it, beside its transcript. */
export const claudeSessionDirectory = (session: TranscriptCandidate) =>
  join(dirname(session.filePath), session.id);

const ProcessSchema = looseRecord({
  pid: z.optional(z.unknown()),
  sessionId: LooseTextSchema,
  startedAt: z.catch(z.number(), 0),
});

// oxlint-disable-next-line visor/comments -- what Claude Code records of its processes
// Claude Code names the session each running process is in at `sessions/<pid>.json` from launch,
// before that session writes its transcript.
export const claudeProcess = async (pid: number, env: NodeJS.ProcessEnv) => {
  try {
    const entry = ProcessSchema.parse(
      JSON.parse(await readFile(join(claudeDirectory(env), 'sessions', `${pid}.json`), 'utf8')),
    );

    return entry.pid === pid
      ? { sessionId: sanitizeSessionId(entry.sessionId), startedAt: entry.startedAt }
      : undefined;
  } catch {
    return undefined;
  }
};
