import { realpath } from 'node:fs/promises';

import { contains } from '@visor/shared/paths.node';
import type { TerminalChatState } from '@visor/shared/terminal-chat';

import type { TranscriptAdapter, TranscriptCandidate } from './adapters/types';

const LSOF_TIMEOUT_MS = 250;

export type OpenFilesReader = (pid: number, rootDir: string) => Promise<string[]>;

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

  let proc: ReturnType<typeof Bun.spawn> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    proc = Bun.spawn(['lsof', '-Fn', '-p', String(pid)], {
      stdout: 'pipe',
      stderr: 'ignore',
    });

    const stdout = proc.stdout;

    if (!stdout || typeof stdout === 'number') return [];

    const read = new Response(stdout).text();

    const output = await Promise.race([
      read,
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => {
          proc?.kill();
          resolve(undefined);
        }, LSOF_TIMEOUT_MS);
      }),
    ]);

    return output ? parseLsofPaths(output, canonicalRoot) : [];
  } catch {
    return [];
  } finally {
    if (timer) clearTimeout(timer);
  }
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

/** Layered transcript matcher with sticky per-pane bindings and cross-pane collision avoidance. */
export const createSessionMatcher = ({
  openFiles = lsofOpenFiles,
}: { openFiles?: OpenFilesReader } = {}) => {
  const bindings = new Map<string, string>();

  const bind = (
    paneKey: string,
    selected: TranscriptCandidate,
    candidates: TranscriptCandidate[],
    state: 'ready' | 'ambiguous' = 'ready',
  ): MatchResult => {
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
      const unclaimed = candidates.filter((candidate) => !claimed.has(candidate.id));
      const pool = unclaimed.length > 0 ? unclaimed : candidates;
      const newest = pool[0]!;

      return bind(paneKey, newest, candidates, unclaimed.length > 1 ? 'ambiguous' : 'ready');
    },
    release: (paneKey: string) => {
      bindings.delete(paneKey);
    },
  };
};
