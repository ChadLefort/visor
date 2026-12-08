import { readBoundedJson } from '@visor/shared/bounded-body';
import { logLineParts } from '@visor/shared/ci/log';
import { CI_LOG_MAX_BYTES } from '@visor/shared/ci/view';
import * as z from 'zod/mini';

import { memoPromise } from '~/server/cache/promises';
import { capture } from '~/server/processes/capture';

import { fetchFailure, GithubFailure, httpFailure, startFailure } from './failures';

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

const StepSchema = z.object({
  name: z.string(),
  conclusion: z.nullish(z.string()),
  started_at: z.nullish(z.string()),
  completed_at: z.nullish(z.string()),
});

type Step = z.output<typeof StepSchema>;

const JobSchema = z.object({
  name: z.catch(z.string(), 'job'),
  steps: z.catch(z.array(StepSchema), []),
});

const second = (time: string) => time.slice(0, 19);

// oxlint-disable-next-line visor/comments
/**
 * GitHub's job log has a timestamp on each line but no step names. This puts each line under the
 * step running at that second, in the "job\tstep\tline" form `gh run view --log` prints and the
 * log view groups by. Like gh, each step's first line starts with a byte-order mark, which keeps
 * adjacent steps with the same name apart.
 */
export const prefixJobLog = (job: string, steps: Step[], log: string) => {
  const timed = steps.filter((step) => step.started_at && step.conclusion !== 'skipped');
  let index = 0;
  let marked = -1;

  return log
    .replace(/\n$/, '')
    .split('\n')
    .map((line) => {
      const { seconds: time, startsStep } = logLineParts(line);

      if (time) {
        while (index + 1 < timed.length) {
          const current = timed[index];
          const next = timed[index + 1];

          if (!current || !next?.started_at || second(next.started_at) > time) break;

          const finished = !current.completed_at || second(current.completed_at) < time;

          if (!finished) {
            if (startsStep) index++;

            break;
          }

          index++;
        }
      }

      const first = index !== marked && !line.startsWith('\uFEFF');

      marked = index;

      return `${job}\t${timed[index]?.name ?? ''}\t${first ? '\uFEFF' : ''}${line}`;
    })
    .join('\n');
};

const JOB_BYTES = 1024 * 1024;

// oxlint-disable-next-line visor/comments -- GitHub job logs carry ANSI color codes, stripped after this read
// Room for the color codes stripped before the log is cut to CI_LOG_MAX_BYTES.
const LOG_TAIL_BYTES = 4 * CI_LOG_MAX_BYTES;

const readLogTail = async (body: ReadableStream<Uint8Array> | null) => {
  const chunks: Uint8Array[] = [];
  let size = 0;

  if (!body) return '';

  for await (const chunk of body) {
    chunks.push(chunk);
    size += chunk.byteLength;

    while (size - (chunks[0]?.byteLength ?? size) >= LOG_TAIL_BYTES) {
      size -= chunks.shift()?.byteLength ?? 0;
    }
  }

  const bytes = Buffer.concat(chunks);

  return bytes.toString('utf8', Math.max(0, bytes.length - LOG_TAIL_BYTES));
};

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

  const { data } = JobSchema.safeParse(await readBoundedJson(metadata.body, { limit: JOB_BYTES }));

  return prefixJobLog(data?.name ?? 'job', data?.steps ?? [], await readLogTail(log.body));
};

export const boundJobLog = (text: string) => {
  const bytes = Buffer.from(text);

  if (bytes.length <= CI_LOG_MAX_BYTES) return { text, truncated: false };

  // Cutting after a newline drops the partial first line, and never splits a character.
  const cut = bytes.indexOf('\n', bytes.length - CI_LOG_MAX_BYTES);

  return { text: cut < 0 ? '' : bytes.toString('utf8', cut + 1), truncated: true };
};
