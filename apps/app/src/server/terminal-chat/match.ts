import { realpath } from 'node:fs/promises';

import { contains } from '@visor/shared/paths.node';
import type { TerminalChatState } from '@visor/shared/terminal-chat';

import { runBoundedCommand } from '~/server/terminals/run-bounded';

import type { ParsedTranscript, TranscriptAdapter, TranscriptCandidate } from './adapters/types';
import { readBoundedTail } from './safe-fs';

// Allow brief clock/startup skew between a CLI spawning and creating its first transcript file.
const PROCESS_START_GRACE_MS = 5_000;
const MAX_SCREEN_SCAN_CANDIDATES = 10;
const SCREEN_TAIL_BYTES = 32_768;
const CANDIDATE_TAIL_BYTES = 16_384;
const MIN_SNIPPET_LENGTH = 24;
const MAX_SNIPPET_LENGTH = 48;

const RESUME_FLAG_PATTERN =
  /(?:^|\s)(?:-r|--resume|-c|--continue|--session|--session-id|--fork)(?:\s|=|$)/;

const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(0x07);
const SGR_ESCAPE = new RegExp(`${ESC}\\[[0-9;]*m`, 'g');
const OSC_ESCAPE = new RegExp(`${ESC}\\][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)`, 'g');
const CSI_ESCAPE = new RegExp(`${ESC}\\[[0-9;?]*[ -/]*[@-~]`, 'g');
const OTHER_ESCAPE = new RegExp(`${ESC}[@-Z\\\\-_]`, 'g');

export type OpenFilesReader = (pid: number, rootDir: string) => Promise<string[]>;

export type ScreenTextReader = () => Promise<string | undefined> | string | undefined;

export type ProcessLaunchInfo = {
  startedAtMs: number;
  resumed: boolean;
};

export type ProcessLaunchReader = (pid: number) => Promise<ProcessLaunchInfo | undefined>;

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

  const output = await runBoundedCommand(['ps', '-o', 'lstart=,args=', '-p', String(pid)], {
    env: { ...process.env, LC_ALL: 'C' },
  });

  return output ? parsePsLaunchOutput(output) : undefined;
};

export type MatchRequest = {
  paneKey: string;
  adapter: TranscriptAdapter;
  cwd?: string;
  home: string;
  pid?: number;
  requestedSessionId?: string;
  readScreen?: ScreenTextReader;
  /** False for a one-off look, as a notification takes, which must not hold the session. */
  claim?: boolean;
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

// A harness that records each process's session settles it outright. A session it names with no
// transcript yet is new (`own` is unset), so a session busy in the same folder can't stand in for it.
const matchProcessSession = async (
  adapter: TranscriptAdapter,
  pid: number | undefined,
  home: string,
  candidates: readonly TranscriptCandidate[],
) => {
  const id = pid ? await adapter.processSession?.(pid, home) : undefined;

  return id ? { own: candidates.find((candidate) => candidate.id === id) } : undefined;
};

const createdAfterLaunch = (candidate: TranscriptCandidate, startedAtMs: number): boolean => {
  const cutoff = startedAtMs - PROCESS_START_GRACE_MS;

  if (candidate.updatedAt < cutoff) return false;

  if (candidate.createdAt !== undefined && candidate.createdAt > 0)
    return candidate.createdAt >= cutoff;

  return true;
};

/** Strips ANSI escape codes and normalizes whitespace for terminal-to-transcript matching. */
export const stripAnsiForMatch = (raw: string): string => {
  const tail = raw.length > SCREEN_TAIL_BYTES ? raw.slice(-SCREEN_TAIL_BYTES) : raw;

  return tail
    .replace(SGR_ESCAPE, '')
    .replace(OSC_ESCAPE, ' ')
    .replace(CSI_ESCAPE, ' ')
    .replace(OTHER_ESCAPE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

/** Extracts distinctive plain-text snippets from a transcript message for screen matching. */
export const extractScreenSnippets = (text: string): string[] => {
  const snippets: string[] = [];

  for (const rawLine of text.split('\n')) {
    const plain = rawLine
      .replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|>\s+)/, '')
      .replace(/[`*_~]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (plain.length < MIN_SNIPPET_LENGTH) continue;

    snippets.push(plain.slice(0, MAX_SNIPPET_LENGTH));
  }

  return snippets;
};

type SnippetCache = Map<string, { updatedAt: number; snippets: string[] }>;

const SNIPPET_CACHE_LIMIT = 256;

const readCandidateSnippets = async (
  adapter: TranscriptAdapter,
  candidate: TranscriptCandidate,
  home: string,
): Promise<string[]> => {
  let parsed: ParsedTranscript;

  if (adapter.readSession) {
    parsed = await adapter.readSession(candidate.id, home, 6).catch(() => ({
      messages: [],
      tools: [],
      hasEarlier: false,
    }));
  } else {
    const tail = await readBoundedTail(candidate.filePath, CANDIDATE_TAIL_BYTES).catch(
      () => undefined,
    );

    if (!tail?.text) return [];

    parsed = adapter.parse(tail.text, 6);
  }

  const snippets: string[] = [];

  for (const message of parsed.messages.slice(-4).reverse()) {
    if (message.role !== 'assistant' && message.role !== 'user') continue;

    for (const snippet of extractScreenSnippets(message.text)) {
      snippets.push(snippet);

      if (snippets.length >= 6) return snippets;
    }
  }

  return snippets;
};

// A candidate's recent messages change only when its transcript does, and a waiting pane asks each second.
const candidateSnippets = async (
  cache: SnippetCache,
  adapter: TranscriptAdapter,
  candidate: TranscriptCandidate,
  home: string,
) => {
  const cached = cache.get(candidate.filePath);

  if (cached?.updatedAt === candidate.updatedAt) return cached.snippets;

  const snippets = await readCandidateSnippets(adapter, candidate, home);

  cache.delete(candidate.filePath);
  cache.set(candidate.filePath, { updatedAt: candidate.updatedAt, snippets });

  const [oldest] = cache.keys();

  if (cache.size > SNIPPET_CACHE_LIMIT && oldest !== undefined) cache.delete(oldest);

  return snippets;
};

const matchScreenContent = async (
  cache: SnippetCache,
  adapter: TranscriptAdapter,
  candidates: readonly TranscriptCandidate[],
  claimed: ReadonlySet<string>,
  home: string,
  readScreen: ScreenTextReader | undefined,
): Promise<TranscriptCandidate | undefined> => {
  if (!readScreen) return undefined;

  const raw = await Promise.resolve(readScreen()).catch(() => undefined);

  if (!raw) return undefined;

  const screen = stripAnsiForMatch(raw);

  if (screen.length < MIN_SNIPPET_LENGTH) return undefined;

  const pool = candidates
    .filter((candidate) => !claimed.has(candidate.id))
    .slice(0, MAX_SCREEN_SCAN_CANDIDATES);

  let best: { candidate: TranscriptCandidate; hits: number } | undefined;

  for (const candidate of pool) {
    const snippets = await candidateSnippets(cache, adapter, candidate, home);
    const hits = snippets.filter((snippet) => screen.includes(snippet)).length;

    if (hits > 0 && (!best || hits > best.hits)) best = { candidate, hits };
  }

  return best?.candidate;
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

// A process's launch never changes, so each pid's is read once.
const launchReader = (processLaunch: ProcessLaunchReader) => {
  const launchCache = new Map<number, ProcessLaunchInfo | null>();

  return async (pid: number | undefined): Promise<ProcessLaunchInfo | undefined> => {
    if (!pid) return undefined;

    if (launchCache.has(pid)) return launchCache.get(pid) ?? undefined;

    const info = await processLaunch(pid).catch(() => undefined);

    if (launchCache.size > 128) launchCache.clear();

    launchCache.set(pid, info ?? null);

    return info;
  };
};

type MatcherState = {
  bindings: ReadonlyMap<string, string>;
  waitingSeen: Map<string, Map<string, number>>;
  snippets: SnippetCache;
  readLaunch: (pid: number | undefined) => Promise<ProcessLaunchInfo | undefined>;
};

// A pane with no binding of its own: the newest transcript nobody else holds that its CLI could
// have written, or one it resumed inside the TUI.
const pickUnbound = async (
  { bindings, waitingSeen, snippets, readLaunch }: MatcherState,
  {
    paneKey,
    adapter,
    home,
    pid,
    readScreen,
    claim,
  }: Pick<MatchRequest, 'paneKey' | 'adapter' | 'home' | 'pid' | 'readScreen' | 'claim'>,
  candidates: TranscriptCandidate[],
): Promise<{ selected: TranscriptCandidate; state: 'ready' | 'ambiguous' } | undefined> => {
  const claimed = claimedByOthers(bindings, paneKey);
  const launch = await readLaunch(pid);

  // A newly launched agent without a resume flag shouldn't hijack an older transcript from the
  // same directory; wait until it writes a new file, updates an interactively resumed one, or
  // displays a prior transcript on screen.
  const eligible =
    launch && !launch.resumed
      ? candidates.filter((candidate) => createdAfterLaunch(candidate, launch.startedAtMs))
      : candidates;

  if (eligible.length === 0) {
    const resumedInTui =
      (claim ? matchResumedActivity(waitingSeen, paneKey, candidates, claimed) : undefined) ??
      (await matchScreenContent(snippets, adapter, candidates, claimed, home, readScreen));

    return resumedInTui && { selected: resumedInTui, state: 'ready' };
  }

  const unclaimed = eligible.filter((candidate) => !claimed.has(candidate.id));
  const pool = unclaimed.length > 0 ? unclaimed : eligible;
  const newest = pool[0]!;

  return { selected: newest, state: unclaimed.length > 1 ? 'ambiguous' : 'ready' };
};

/** Layered transcript matcher with sticky per-pane bindings and cross-pane collision avoidance. */
export const createSessionMatcher = ({
  openFiles = lsofOpenFiles,
  processLaunch = psProcessLaunch,
}: { openFiles?: OpenFilesReader; processLaunch?: ProcessLaunchReader } = {}) => {
  const bindings = new Map<string, string>();
  const owners = new Map<string, number>();
  const waitingSeen = new Map<string, Map<string, number>>();
  const snippets: SnippetCache = new Map();
  const readLaunch = launchReader(processLaunch);

  return {
    resolve: async ({
      paneKey,
      adapter,
      cwd,
      home,
      pid,
      requestedSessionId,
      readScreen,
      claim = true,
    }: MatchRequest): Promise<MatchResult> => {
      const bind = (
        selected: TranscriptCandidate,
        candidates: TranscriptCandidate[],
        state: 'ready' | 'ambiguous' = 'ready',
      ): MatchResult => {
        if (claim) {
          waitingSeen.delete(paneKey);
          bindings.set(paneKey, selected.id);
        }

        return { state, selected, candidates };
      };

      const wait = (candidates: TranscriptCandidate[]): MatchResult => {
        if (claim) {
          bindings.delete(paneKey);
          waitingSeen.delete(paneKey);
        }

        return { state: 'waiting', candidates };
      };

      const candidates = await adapter.discover(cwd, home);

      if (candidates.length === 0) return wait(candidates);

      if (requestedSessionId) {
        const requested = candidates.find((candidate) => candidate.id === requestedSessionId);

        if (requested) return bind(requested, candidates);
      }

      const named = await matchProcessSession(adapter, pid, home, candidates);

      if (named) return named.own ? bind(named.own, candidates) : wait(candidates);

      // Harnesses backed by a single shared SQLite database cannot distinguish sessions by open FD.
      const byPid = adapter.readSession
        ? undefined
        : await matchOpenFile(openFiles, pid, adapter.rootDir(home), candidates);

      if (byPid) return bind(byPid, candidates);

      const stickyId = bindings.get(paneKey);

      const sticky = stickyId
        ? candidates.find((candidate) => candidate.id === stickyId)
        : undefined;

      if (sticky) return bind(sticky, candidates);

      const unbound = await pickUnbound(
        { bindings, waitingSeen, snippets, readLaunch },
        { paneKey, adapter, home, pid, readScreen, claim },
        candidates,
      );

      return unbound
        ? bind(unbound.selected, candidates, unbound.state)
        : { state: 'waiting', candidates };
    },
    /** Holds a pane's binding for one viewer, until that viewer's `release`. */
    retain: (paneKey: string) => {
      owners.set(paneKey, (owners.get(paneKey) ?? 0) + 1);
    },
    release: (paneKey: string) => {
      const left = (owners.get(paneKey) ?? 1) - 1;

      if (left > 0) {
        owners.set(paneKey, left);

        return;
      }

      owners.delete(paneKey);
      bindings.delete(paneKey);
      waitingSeen.delete(paneKey);
    },
  };
};
