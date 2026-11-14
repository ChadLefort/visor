import * as z from 'zod/mini';

import { webUrl } from '../wire';

const CONTROL = /[\p{Cc}\p{Cf}]/u;

/** Text the views show as is: up to `limit` characters, with no control or format characters. */
export const plainText = (limit = 2048) =>
  z.string().check(
    z.maxLength(limit),
    z.refine((value) => !CONTROL.test(value)),
  );

const isSafeExternalUrl = (value: string) => {
  if (
    value.length > 2048 ||
    CONTROL.test(value) ||
    /[\s\\?#%]/u.test(value) ||
    !/^https:\/\/[^/@]+(?:\/|$)/.test(value) ||
    value.includes('/../') ||
    value.includes('/./')
  )
    return false;

  const url = webUrl(value);

  return Boolean(
    url?.protocol === 'https:' &&
    url.hostname.includes('.') &&
    !url.port &&
    !url.search &&
    !url.hash,
  );
};

export const ExternalLinkSchema = z.discriminatedUnion('state', [
  z.strictObject({
    state: z.literal('available'),
    url: z.string().check(z.refine(isSafeExternalUrl)),
  }),
  z.strictObject({ state: z.literal('unavailable'), reason: plainText().check(z.minLength(1)) }),
]);

export type ExternalLink = z.infer<typeof ExternalLinkSchema>;

/** One explicit OWNER/REPO, with no part that reads as an option or a relative path. */
export const isGithubRepository = (repository: string) =>
  repository.length <= 160 &&
  /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) &&
  repository.split('/').every((part) => !part.startsWith('-') && part !== '.' && part !== '..');

export const unavailableLink = (reason: string): ExternalLink => ({ state: 'unavailable', reason });

/** An https URL with no credentials, query, fragment or port, or undefined for anything else. */
export const httpsUrl = (value: unknown) => {
  if (
    typeof value !== 'string' ||
    value.length > 2048 ||
    /[\s\p{Cc}\p{Cf}\\?#%]/u.test(value) ||
    !/^https:\/\/[^/@]+(?:\/|$)/.test(value)
  )
    return undefined;

  try {
    const url = new URL(value);

    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.port ||
      !url.hostname.includes('.') ||
      value.includes('/../') ||
      value.includes('/./')
    )
      return undefined;

    return url;
  } catch {
    // Invalid external URLs are never offered as trusted integration links.

    return undefined;
  }
};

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

  if (!isGithubRepository(repo) || ids.some((id) => !Number.isSafeInteger(id) || id < 1))
    return unavailableLink('GitHub identity is unavailable.');

  const suffix =
    'pr' in identity
      ? `/pull/${identity.pr}`
      : `/actions/runs/${identity.run}${identity.job !== undefined ? `/job/${identity.job}` : ''}`;

  const paths = [`/${repo}${suffix}`];

  if ('run' in identity && identity.job !== undefined)
    paths.push(`/${repo}/runs/${identity.run}/jobs/${identity.job}`);

  if (
    !url ||
    url.hostname !== 'github.com' ||
    !paths.some((path) => url.pathname.toLowerCase() === path.toLowerCase())
  )
    return unavailableLink('A matching GitHub URL was not observed.');

  return { state: 'available', url: url.href };
};

// Only call after the checkout origin has been verified against the repository.
export const repositoryLink = (repo: string): ExternalLink =>
  isGithubRepository(repo)
    ? { state: 'available', url: `https://github.com/${repo}` }
    : unavailableLink('A verified repository is unavailable.');
