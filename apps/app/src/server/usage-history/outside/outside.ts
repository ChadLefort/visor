import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';

import type { AnyModel } from '@earendil-works/pi-ai';
import { calculateCost } from '@earendil-works/pi-ai/models';
import { getLogger } from '@logtape/logtape';
import { errorCode, isMissing } from '@visor/shared/fs-errors';

import { localDay } from '~/server/time/local-day';

import { addResponse } from '../ledger';
import type { DayUsage } from '../ledger';
import { claudeLogs } from './claude';
import { codexLogs } from './codex';
import { copilotLogs } from './copilot';
import { piLogs } from './pi';
import type { LoggedResponse, SessionLogs } from './session-logs';

export type FindModel = (provider: string, modelId: string) => AnyModel | undefined;

export type OutsideSession = { key: string; cwd: string; days: DayUsage };

type LogFile = { offset: number; read: ReturnType<SessionLogs['reader']> };

type Counted = {
  timeZone: string;
  files: Map<string, LogFile>;
  responses: Map<string, number>;
  sessions: Map<string, OutsideSession>;
};

const AGENTS: readonly SessionLogs[] = [claudeLogs, codexLogs, copilotLogs, piLogs];

const PRICED_BY: Record<string, readonly string[]> = {
  'claude-code': ['anthropic'],
  'openai-codex': ['openai-codex', 'openai'],
};

const NEWLINE = 10;

const logger = getLogger(['visor', 'usage']);

export const outsideModel = (find: FindModel, provider: string, modelId: string) =>
  (PRICED_BY[provider] ?? [provider])
    .map((catalog) => find(catalog, modelId))
    .find((model) => model !== undefined);

const unlessUnreadable = <T>(reading: Promise<T>) =>
  reading.catch((error: unknown) => {
    if (!isMissing(error)) {
      logger.warn("An agent's logs couldn't be read: {code}", {
        code: errorCode(error) ?? 'unknown',
      });
    }

    return undefined;
  });

const logsIn = async (folder: string) => {
  const paths = (await unlessUnreadable(readdir(folder, { recursive: true }))) ?? [];

  // oxlint-disable-next-line visor/comments -- how Claude Code lays out its logs
  // A session's own file sorts before its subagents', which can start in a deeper folder.
  return paths
    .filter((path) => path.endsWith('.jsonl'))
    .toSorted()
    .map((path) => join(folder, path));
};

const readLines = async (path: string, from: number, onLine: (line: string) => void) => {
  let offset = from;
  let partial = Buffer.alloc(0);

  for await (const chunk of Bun.file(path).slice(from).stream()) {
    const bytes = Buffer.concat([partial, chunk]);
    const end = bytes.lastIndexOf(NEWLINE) + 1;

    for (const line of bytes.toString('utf8', 0, end).split('\n')) onLine(line);

    offset += end;
    partial = bytes.subarray(end);
    await nextTurn();
  }

  return offset;
};

const parsed = (line: string): unknown => {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
};

const priced = ({ usage, cost = 0 }: LoggedResponse, model: AnyModel | undefined) => {
  const whole = {
    ...usage,
    totalTokens: usage.input + usage.output + usage.cacheRead + usage.cacheWrite,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: cost },
  };

  if (model && !cost) calculateCost(model, whole);

  return whole;
};

const countResponse = (
  { responses, sessions, timeZone }: Counted,
  response: LoggedResponse,
  find: FindModel,
) => {
  const { id, provider, model, session: key } = response;
  const usage = priced(response, outsideModel(find, provider, model));

  if (responses.has(id) || usage.totalTokens === 0) return;

  const session: OutsideSession = sessions.get(key) ?? {
    key,
    cwd: response.cwd,
    days: new Map(),
  };

  responses.set(id, response.at);
  sessions.set(key, session);

  addResponse(session.days, localDay(response.at, timeZone), `${provider}/${model}`, usage);
};

const readFileOnwards = async (
  counted: Counted,
  before: Counted['files'],
  { agent, path }: { agent: SessionLogs; path: string },
  since: number,
  find: FindModel,
) => {
  const info = await stat(path);

  if (info.mtimeMs < since) return;

  const known = before.get(path);
  const file = known && known.offset <= info.size ? known : { offset: 0, read: agent.reader() };

  counted.files.set(path, file);

  if (file.offset === info.size) return;

  file.offset = await readLines(path, file.offset, (line) => {
    if (!agent.marks.some((mark) => line.includes(mark))) return;

    for (const response of file.read(parsed(line))) {
      if (response.at >= since) countResponse(counted, response, find);
    }
  });
};

const forgetBefore = ({ responses, sessions, timeZone }: Counted, since: number) => {
  const oldest = localDay(since, timeZone);

  for (const [id, at] of responses) {
    if (at < since) responses.delete(id);
  }

  for (const [key, { days }] of sessions) {
    for (const day of days.keys()) {
      if (day < oldest) days.delete(day);
    }

    if (!days.size) sessions.delete(key);
  }
};

const nothing = (timeZone: string): Counted => ({
  timeZone,
  files: new Map(),
  responses: new Map(),
  sessions: new Map(),
});

// oxlint-disable-next-line visor/comments -- pi-claude-code runs claude with --no-session-persistence
// Visor's own Claude Code turns keep no log, so nothing read here is counted twice.
export const createOutsideUsage = (env = process.env) => {
  let counted: Counted | undefined;
  let latest: Promise<unknown> = Promise.resolve();

  const read = async (since: number, timeZone: string, find: FindModel) => {
    if (counted?.timeZone !== timeZone) counted = nothing(timeZone);

    const current = counted;
    const before = current.files;

    current.files = new Map();
    forgetBefore(current, since);

    for (const agent of AGENTS) {
      for (const folder of agent.folders(env)) {
        for (const path of await logsIn(folder)) {
          await unlessUnreadable(readFileOnwards(current, before, { agent, path }, since, find));
        }
      }
    }

    return [...current.sessions.values()];
  };

  return (since: number, timeZone: string, find: FindModel): Promise<OutsideSession[]> => {
    const next = latest.catch(() => {}).then(() => read(since, timeZone, find));

    latest = next;

    return next;
  };
};
