import * as z from 'zod/mini';

import { webUrl } from '../wire';

const CONTROL = /[\p{Cc}\p{Cf}]/u;

export const plainText = (limit = 2048) =>
  z.string().check(
    z.maxLength(limit),
    z.refine((value) => !CONTROL.test(value)),
  );

export const httpsUrl = (value: unknown) => {
  if (
    typeof value !== 'string' ||
    value.length > 2048 ||
    CONTROL.test(value) ||
    /[\s\\?#%]/u.test(value) ||
    !/^https:\/\/[^/@]+(?:\/|$)/.test(value) ||
    value.includes('/../') ||
    value.includes('/./')
  ) {
    return undefined;
  }

  const url = webUrl(value);

  return url && url.hostname.includes('.') && !url.port ? url : undefined;
};

const isSafeExternalUrl = (value: string) => httpsUrl(value) !== undefined;

export const ExternalLinkSchema = z.discriminatedUnion('state', [
  z.strictObject({
    state: z.literal('available'),
    url: z.string().check(z.refine(isSafeExternalUrl)),
  }),
  z.strictObject({ state: z.literal('unavailable'), reason: plainText().check(z.minLength(1)) }),
]);

export type ExternalLink = z.infer<typeof ExternalLinkSchema>;

export const isGithubRepository = (repository: string) =>
  repository.length <= 160 &&
  /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) &&
  repository.split('/').every((part) => !part.startsWith('-') && part !== '.' && part !== '..');

export const unavailableLink = (reason: string): ExternalLink => ({ state: 'unavailable', reason });

export const githubLink = (
  value: unknown,
  repo: string,
  identity: { pr: number } | { run: number; job?: number },
): ExternalLink => {
  const url = httpsUrl(value);

  const ids =
    'pr' in identity
      ? [identity.pr]
      : [identity.run, ...(identity.job !== undefined ? [identity.job] : [])];

  if (!isGithubRepository(repo) || ids.some((id) => !Number.isSafeInteger(id) || id < 1)) {
    return unavailableLink('GitHub identity is unavailable.');
  }

  const suffix =
    'pr' in identity
      ? `/pull/${identity.pr}`
      : `/actions/runs/${identity.run}${identity.job !== undefined ? `/job/${identity.job}` : ''}`;

  const paths = [`/${repo}${suffix}`];

  if ('run' in identity && identity.job !== undefined) {
    paths.push(`/${repo}/runs/${identity.run}/jobs/${identity.job}`);
  }

  if (
    !url ||
    url.hostname !== 'github.com' ||
    !paths.some((path) => url.pathname.toLowerCase() === path.toLowerCase())
  ) {
    return unavailableLink('A matching GitHub URL was not observed.');
  }

  return { state: 'available', url: url.href };
};

// Only call after the checkout origin has been verified against the repository.
export const repositoryLink = (repo: string): ExternalLink =>
  isGithubRepository(repo)
    ? { state: 'available', url: `https://github.com/${repo}` }
    : unavailableLink('A verified repository is unavailable.');
