// What a failed GitHub call means for the owner, read from how gh ended or how GitHub answered.
import { record, text } from '@visor/shared/json-shape';

export type GithubFailureKind =
  'not-found' | 'signed-out' | 'rate-limited' | 'offline' | 'slow' | 'missing' | 'other';

/**
 * A GitHub call that failed, and why. Only `other` keeps a `reason`: GitHub's own short words, with
 * addresses and anything like a token taken out. Its message names only the kind, so logs stay safe.
 */
export class GithubFailure extends Error {
  constructor(
    readonly kind: GithubFailureKind,
    readonly reason?: string,
    options?: ErrorOptions,
  ) {
    super(`GitHub call failed: ${kind}.`, options);
    this.name = 'GithubFailure';
  }
}

export const GITHUB_READ_FAILED = 'GitHub read failed.';

export const GITHUB_CHANGE_FAILED = "GitHub didn't accept that.";

// The first line gh prints that says each kind. A private repository the account can't see answers
// as not found, so that's all gh can tell us.
const GH_SAYS: [GithubFailureKind, RegExp][] = [
  ['signed-out', /gh auth login|Bad credentials|HTTP 401/i],
  ['rate-limited', /rate limit/i],
  ['not-found', /Could not resolve to|Not Found|HTTP 404/i],
  [
    'offline',
    /error connecting to|dial tcp|no such host|connection refused|network is unreachable|i\/o timeout|TLS handshake/i,
  ],
];

const TOKEN = /\b(?:gh[opsur]_|github_pat_)\w+/g;

const REASON_LENGTH = 200;

/** GitHub's own reason from what gh printed or an API answer's message, short and safe to show. */
export const githubReason = (said: string) => {
  const line =
    Bun.stripANSI(said)
      .split('\n')
      .map((part) => part.trim())
      .find(Boolean) ?? '';

  const reason = line
    .replace(TOKEN, '')
    .replace(/\s*\(?https?:\/\/[^\s)]*\)?/g, '')
    .replace(/\s*\(HTTP \d{3}\)/g, '')
    .replace(/\s*\(\w+(?:\.\w+)+\)$/, '')
    .replace(/^(?:(?:gh|GraphQL|HTTP \d{3}|failed to [\w ]+):\s*)+/i, '')
    .replace(/\p{Cc}/gu, '')
    .trim();

  return reason.length > REASON_LENGTH ? `${reason.slice(0, REASON_LENGTH - 1)}…` : reason;
};

type GhEnded = { code: number; signal: unknown; overLimit: boolean; stderr: string };

/** Why gh failed, from its exit and stderr. gh exits 4 when it has no login at all. */
export const ghFailure = ({ code, signal, overLimit, stderr }: GhEnded, options?: ErrorOptions) => {
  // Visor stops gh only when it runs too long or prints too much.
  if (signal) return new GithubFailure(overLimit ? 'other' : 'slow', undefined, options);

  if (code === 4) return new GithubFailure('signed-out', undefined, options);

  const kind = GH_SAYS.find(([, pattern]) => pattern.test(stderr))?.[0] ?? 'other';

  return new GithubFailure(
    kind,
    kind === 'other' ? githubReason(stderr) || undefined : undefined,
    options,
  );
};

/** Bun can't start a command it can't find, and says so with ENOENT. */
export const startFailure = (error: unknown) =>
  new GithubFailure(record(error).code === 'ENOENT' ? 'missing' : 'other', undefined, {
    cause: error,
  });

const STATUS_KINDS: Partial<Record<number, GithubFailureKind>> = {
  401: 'signed-out',
  404: 'not-found',
  429: 'rate-limited',
};

/** Why an API answer failed, from its status, rate limit header and message. */
export const httpFailure = async (response: Response) => {
  const message = text(record(await response.json().catch(() => undefined)).message);

  const kind =
    response.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(message)
      ? 'rate-limited'
      : (STATUS_KINDS[response.status] ?? 'other');

  return new GithubFailure(kind, kind === 'other' ? githubReason(message) || undefined : undefined);
};

/** A request that got no answer: too slow, or GitHub couldn't be reached. */
export const fetchFailure = (error: unknown) =>
  error instanceof GithubFailure
    ? error
    : new GithubFailure(record(error).name === 'TimeoutError' ? 'slow' : 'offline', undefined, {
        cause: error,
      });

const SAYS: Record<Exclude<GithubFailureKind, 'other'>, (subject: string) => string> = {
  'not-found': (subject) =>
    `GitHub couldn't find that ${subject} or repository. A private one the signed-in account can't see looks the same.`,
  'signed-out': () =>
    "gh isn't signed in to GitHub, or its token was refused. Check `gh auth status`.",
  'rate-limited': () => 'GitHub is rate limiting this account. Try again in a few minutes.',
  offline: () => "Couldn't reach GitHub. Check the network connection.",
  slow: () => "GitHub didn't answer in time. Try again.",
  missing: () => "The GitHub CLI, gh, isn't installed. Install it and run `gh auth login`.",
};

export type FailureWording = {
  /** What the call was after, for not found. */
  subject?: string;
  /** The owner's own change, rather than a read. */
  change?: boolean;
};

/** What to tell the owner about a failure. Anything unrecognised shows GitHub's own reason. */
export const failureMessage = (
  { kind, reason }: GithubFailure,
  { subject = 'pull request', change = false }: FailureWording = {},
) => {
  if (kind !== 'other') return SAYS[kind](subject);

  if (!reason) return change ? GITHUB_CHANGE_FAILED : GITHUB_READ_FAILED;

  return change ? `GitHub said no: ${reason}` : `GitHub read failed: ${reason}`;
};
