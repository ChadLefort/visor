import { logLineParts } from '@visor/shared/ci/log';
import { CI_LOG_MAX_BYTES } from '@visor/shared/ci/view';

import { memoPromise } from '@/server/cache/promises';
import { capture } from '@/server/processes/capture';

import { fetchFailure, GithubFailure, httpFailure, startFailure } from './failures';

/** A GET against GitHub's REST API as the owner, returning the response. */
export type GithubFetch = (path: string, signal?: AbortSignal) => Promise<Response>;

const readToken = async () => {
  // Its stderr is never read, since it can carry credentials.
  const result = await capture(['gh', 'auth', 'token', '--hostname', 'github.com'], {
    env: process.env,
    timeout: 10_000,
    stderr: 'ignore',
  }).catch((error: unknown) => {
    throw startFailure(error);
  });

  const token = result.stdout.trim();

  if (!result.ok || !token) throw new GithubFailure('signed-out');

  return token;
};

/**
 * REST reads with the token of the owner's `gh` login, kept in memory only. A rejected token is
 * read again once, so `gh auth refresh` takes effect without a restart.
 */
export const createGithubFetch = (token: () => Promise<string> = readToken): GithubFetch => {
  const current = memoPromise(token);

  const request = async (path: string, signal?: AbortSignal) => {
    return fetch(`https://api.github.com/${path}`, {
      signal: AbortSignal.any([AbortSignal.timeout(30_000), ...(signal ? [signal] : [])]),
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${await current()}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
  };

  return async (path, signal) => {
    const response = await request(path, signal);

    if (response.status !== 401) return response;

    current.clear();

    return request(path, signal);
  };
};

type Step = {
  name: string;
  conclusion?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
};

const second = (time: string) => time.slice(0, 19);

/**
 * GitHub's job log has a timestamp on each line but no step names. This puts each line under the
 * step running at that second, in the "job\tstep\tline" form `gh run view --log` prints and the
 * log view groups by. A step's own log begins with its "##[group]" line. Like gh, each step's first
 * line starts with a byte-order mark, which keeps adjacent steps with the same name apart.
 */
export const prefixJobLog = (job: string, steps: Step[], log: string) => {
  // Skipped steps print nothing.
  const timed = steps.filter((step) => step.started_at && step.conclusion !== 'skipped');
  let index = 0;
  let marked = -1;

  return log
    .replace(/\n$/, '')
    .split('\n')
    .map((line) => {
      const { seconds: time, startsGroup } = logLineParts(line);

      if (time)
        while (index + 1 < timed.length) {
          const current = timed[index];
          const next = timed[index + 1];

          if (!current || !next?.started_at || second(next.started_at) > time) break;

          const finished = !current.completed_at || second(current.completed_at) < time;

          if (!finished && !startsGroup) break;

          index++;
        }

      const first = index !== marked && !line.startsWith('\uFEFF');

      marked = index;

      return `${job}\t${timed[index]?.name ?? ''}\t${first ? '\uFEFF' : ''}${line}`;
    })
    .join('\n');
};

/** One Actions job's log with step prefixes, without downloading the whole run's archive. */
export const readJobLog = async (
  github: GithubFetch,
  repository: string,
  job: number,
  signal?: AbortSignal,
) => {
  const [metadata, log] = await Promise.all([
    github(`repos/${repository}/actions/jobs/${job}`, signal),
    github(`repos/${repository}/actions/jobs/${job}/logs`, signal),
  ]).catch((error: unknown) => {
    throw fetchFailure(error);
  });

  const failed = [metadata, log].find((response) => !response.ok);

  if (failed) throw await httpFailure(failed);

  const { name, steps } = (await metadata.json()) as { name?: unknown; steps?: unknown };

  return prefixJobLog(
    typeof name === 'string' ? name : 'job',
    Array.isArray(steps) ? (steps as Step[]) : [],
    await log.text(),
  );
};

/** A job log's end when it's too long for the browser, where its failures are. */
export const boundJobLog = (text: string) => {
  const bytes = Buffer.from(text);

  if (bytes.length <= CI_LOG_MAX_BYTES) return { text, truncated: false };

  // Cutting after a newline drops the partial first line, and never splits a character.
  const cut = bytes.indexOf('\n', bytes.length - CI_LOG_MAX_BYTES);

  return { text: cut < 0 ? '' : bytes.toString('utf8', cut + 1), truncated: true };
};
