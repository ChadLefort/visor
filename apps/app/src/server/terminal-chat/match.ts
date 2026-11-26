import { realpath } from 'node:fs/promises';

import { contains } from '@visor/shared/paths.node';
import type { TerminalChatState } from '@visor/shared/terminal-chat';

import type { TranscriptAdapter, TranscriptCandidate } from './adapters/types';

const SUBPROCESS_TIMEOUT_MS = 250;
// Allow brief clock/startup skew between a CLI spawning and creating its first transcript file.
const PROCESS_START_GRACE_MS = 5_000;

const RESUME_FLAG_PATTERN =
  /(?:^|\s)(?:-r|--resume|-c|--continue|--session|--session-id|--fork)(?:\s|=|$)/;

export type OpenFilesReader = (pid: number, rootDir: string) => Promise<string[]>;

export type ProcessLaunchInfo = {
  startedAtMs: number;
  resumed: boolean;
};

export type ProcessLaunchReader = (pid: number) => Promise<ProcessLaunchInfo | undefined>;

const runBoundedCommand = async (argv: string[]): Promise<string | undefined> => {
  let proc: ReturnType<typeof Bun.spawn> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    proc = Bun.spawn(argv, { stdout: 'pipe', stderr: 'ignore' });

    const stdout = proc.stdout;

    if (!stdout || typeof stdout === 'number') return undefined;

    const read = new Response(stdout).text();

    return await Promise.race([
      read,
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => {
          proc?.kill();
          resolve(undefined);
        }, SUBPROCESS_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return undefined;
  } finally {
    if (timer) clearTimeout(timer);
  }
};

export const parseLsofPaths = (output: string, canonicalRoot: string): string[] => {
  const matched: string[] = [];

  for (const line of output.split('\n')) {
    if (!line.startsWith('n/')) continue;

    const candidate = line.slice(1).trim();

    if (candidate && contains(canonicalRoot, candidate) && candidate !== canonicalRoot)
      matched.push(candidate);
  }

  return matched;
};

/** Inspects open files for `pid` via `lsof` with a 250ms timeout, confined strictly under `rootDir`. */
const lsofOpenFiles: OpenFilesReader = async (pid, rootDir) => {
  if (!Number.isSafeInteger(pid) || pid <= 0) return [];

  const canonicalRoot = await realpath(rootDir).catch(() => undefined);

  if (!canonicalRoot) return [];

  const output = await runBoundedCommand(['lsof', '-Fn', '-p', String(pid)]);

  return output ? parseLsofPaths(output, canonicalRoot) : [];
};

/** Parses `ps -o lstart=,args= -p <pid>` into a start timestamp and whether a resume flag was passed. */
export const parsePsLaunchOutput = (output: string): ProcessLaunchInfo | undefined => {
  const line = output
    .split('\n')
    .map((part) => part.trim())
    .find(Boolean);

  if (!line) return undefined;

  // `lstart` emits 5 whitespace-delimited fields: `Thu Nov 26 11:40:00 2026 <args...>`.
  const match = /^(\S+\s+\S+\s+\d+\s+\d+:\d+:\d+\s+\d{4})(?:\s+(.*))?$/.exec(line);

  if (!match) return undefined;

  const startedAtMs = Date.parse(match[1]!);

  if (!Number.isFinite(startedAtMs)) return undefined;

  const args = match[2] ?? '';

  return { startedAtMs, resumed: RESUME_FLAG_PATTERN.test(args) };
};

const psProcessLaunch: ProcessLaunchReader = async (pid) => {
  if (!Number.isSafeInteger(pid) || pid <= 0) return undefined;

  const output = await runBoundedCommand(['ps', '-o', 'lstart=,args=', '-p', String(pid)]);

  return output ? parsePsLaunchOutput(output) : undefined;
};

export type MatchRequest = {
  paneKey: string;
  adapter: TranscriptAdapter;
  cwd?: string;
  home: string;
  pid?: number;
  requestedSessionId?: string;
};

export type MatchResult = {
  state: Exclude<TerminalChatState, 'unsupported'>;
  selected?: TranscriptCandidate;
  candidates: TranscriptCandidate[];
};

const claimedByOthers = (bindings: ReadonlyMap<string, string>, paneKey: string) => {
  const claimed = new Set<string>();

  for (const [key, sessionId] of bindings) {
    if (key !== paneKey) claimed.add(sessionId);
  }

  return claimed;
};

const matchOpenFile = async (
  openFiles: OpenFilesReader,
  pid: number | undefined,
  rootDir: string,
  candidates: readonly TranscriptCandidate[],
) => {
  if (!pid || candidates.length === 0) return undefined;

  const paths = await openFiles(pid, rootDir).catch(() => []);

  if (paths.length === 0) return undefined;

  const pathSet = new Set(paths);

  return candidates.find((candidate) => pathSet.has(candidate.filePath));
};

const createdAfterLaunch = (candidate: TranscriptCandidate, startedAtMs: number): boolean => {
  const cutoff = startedAtMs - PROCESS_START_GRACE_MS;

  if (candidate.updatedAt < cutoff) return false;

  if (candidate.createdAt !== undefined && candidate.createdAt > 0)
    return candidate.createdAt >= cutoff;

  return true;
};

const matchResumedActivity = (
  waitingSeen: Map<string, Map<string, number>>,
  paneKey: string,
  candidates: TranscriptCandidate[],
  claimed: ReadonlySet<string>,
): TranscriptCandidate | undefined => {
  const seen = waitingSeen.get(paneKey);

  if (!seen) {
    waitingSeen.set(
      paneKey,
      new Map(candidates.map((candidate) => [candidate.id, candidate.updatedAt])),
    );

    return undefined;
  }

  const active = candidates.find((candidate) => {
    if (claimed.has(candidate.id)) return false;

    const baseline = seen.get(candidate.id);

    return baseline !== undefined && candidate.updatedAt > baseline;
  });

  if (active) return active;

  for (const candidate of candidates) {
    if (!seen.has(candidate.id)) seen.set(candidate.id, candidate.updatedAt);
  }

  return undefined;
};

/** Layered transcript matcher with sticky per-pane bindings and cross-pane collision avoidance. */
export const createSessionMatcher = ({
  openFiles = lsofOpenFiles,
  processLaunch = psProcessLaunch,
}: { openFiles?: OpenFilesReader; processLaunch?: ProcessLaunchReader } = {}) => {
  const bindings = new Map<string, string>();
  const launchCache = new Map<number, ProcessLaunchInfo | null>();
  const waitingSeen = new Map<string, Map<string, number>>();

  const readLaunch = async (pid: number | undefined): Promise<ProcessLaunchInfo | undefined> => {
    if (!pid) return undefined;

    if (launchCache.has(pid)) return launchCache.get(pid) ?? undefined;

    const info = await processLaunch(pid).catch(() => undefined);

    if (launchCache.size > 128) launchCache.clear();

    launchCache.set(pid, info ?? null);

    return info;
  };

  const bind = (
    paneKey: string,
    selected: TranscriptCandidate,
    candidates: TranscriptCandidate[],
    state: 'ready' | 'ambiguous' = 'ready',
  ): MatchResult => {
    waitingSeen.delete(paneKey);
    bindings.set(paneKey, selected.id);

    return { state, selected, candidates };
  };

  return {
    resolve: async ({
      paneKey,
      adapter,
      cwd,
      home,
      pid,
      requestedSessionId,
    }: MatchRequest): Promise<MatchResult> => {
      const candidates = await adapter.discover(cwd, home);

      if (candidates.length === 0) {
        bindings.delete(paneKey);
        waitingSeen.delete(paneKey);

        return { state: 'waiting', candidates: [] };
      }

      if (requestedSessionId) {
        const requested = candidates.find((candidate) => candidate.id === requestedSessionId);

        if (requested) return bind(paneKey, requested, candidates);
      }

      const byPid = await matchOpenFile(openFiles, pid, adapter.rootDir(home), candidates);

      if (byPid) return bind(paneKey, byPid, candidates);

      const stickyId = bindings.get(paneKey);

      const sticky = stickyId
        ? candidates.find((candidate) => candidate.id === stickyId)
        : undefined;

      if (sticky) return bind(paneKey, sticky, candidates);

      const claimed = claimedByOthers(bindings, paneKey);
      const launch = await readLaunch(pid);

      // A newly launched agent without a resume flag shouldn't hijack an older transcript from the
      // same directory; wait until it writes a new file or updates an interactively resumed one.
      const eligible =
        launch && !launch.resumed
          ? candidates.filter((candidate) => createdAfterLaunch(candidate, launch.startedAtMs))
          : candidates;

      if (eligible.length === 0) {
        const resumedInTui = matchResumedActivity(waitingSeen, paneKey, candidates, claimed);

        if (resumedInTui) return bind(paneKey, resumedInTui, candidates);

        return { state: 'waiting', candidates };
      }

      const unclaimed = eligible.filter((candidate) => !claimed.has(candidate.id));
      const pool = unclaimed.length > 0 ? unclaimed : eligible;
      const newest = pool[0]!;

      return bind(paneKey, newest, candidates, unclaimed.length > 1 ? 'ambiguous' : 'ready');
    },
    release: (paneKey: string) => {
      bindings.delete(paneKey);
      waitingSeen.delete(paneKey);
    },
  };
};
