import * as z from 'zod/mini';

import { readBoundedJson } from '../bounded-body';
import { LATEST_RELEASE_API } from '../site';
import { RELEASE_VERSION } from './build-version';

const ANSWER = { limit: 1_000_000, deadline: 10_000 };

const LatestSchema = z.object({
  tag_name: z.string().check(z.startsWith('v')),
  draft: z.literal(false),
  prerelease: z.literal(false),
});

export const readLatestRelease = async (download: typeof fetch, closing?: AbortSignal) => {
  const deadline = AbortSignal.timeout(ANSWER.deadline);
  const signal = closing ? AbortSignal.any([closing, deadline]) : deadline;

  const response = await download(LATEST_RELEASE_API, {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'Visor' },
    signal,
  });

  if (!response.ok) return undefined;

  const answer = await readBoundedJson(response.body, { ...ANSWER, signal });
  const version = LatestSchema.safeParse(answer).data?.tag_name.slice(1);

  return version && RELEASE_VERSION.test(version) ? version : undefined;
};
