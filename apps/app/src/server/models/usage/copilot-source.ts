import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import {
  type CopilotUsageSources,
  USAGE_ACCOUNTS_FILE,
  UsageAccountsSchema,
} from '@visor/shared/models/provider-usage';
import * as z from 'zod/mini';

import { writeFileAtomic } from '@/server/files/write-atomic';
import { GithubFailure } from '@/server/github/failures';
import type { GithubFetch } from '@/server/github/rest';
import { homeDirectory } from '@/server/runtime/home';

/**
 * The machine-wide file every visor build reads Copilot's chosen pool from, in Visor's shared config
 * folder, where visor keeps what all its builds share.
 */
export const usageAccountsPath = () =>
  join(
    process.env.XDG_CONFIG_HOME || join(homeDirectory(), '.config'),
    'visor',
    USAGE_ACCOUNTS_FILE,
  );

const readAccounts = async (path: string) => {
  try {
    const parsed = UsageAccountsSchema.safeParse(JSON.parse(await readFile(path, 'utf8')));

    return parsed.success ? parsed.data : {};
  } catch {
    // No choice saved yet is the owner's own seat.
    return {};
  }
};

/** The organization Copilot's usage comes from, or null for the owner's own seat. */
export const readCopilotOrganization = async (path: string) =>
  (await readAccounts(path))['github-copilot']?.organization ?? null;

/** Saves whose pool Copilot's usage comes from, keeping what else the file says. */
export const saveCopilotOrganization = async (path: string, organization: string | null) => {
  const { 'github-copilot': _previous, ...rest } = await readAccounts(path);
  const next = organization ? { ...rest, 'github-copilot': { organization } } : rest;

  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFileAtomic(path, `${JSON.stringify(next, null, 2)}\n`);
};

const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

const CopilotUserSchema = z.object({
  organization_list: z.optional(z.array(z.object({ login: z.string() }))),
});

// The organizations that give the owner's Copilot seat, as Copilot itself lists them.
const seatOrganizations = async (github: GithubFetch, signal?: AbortSignal) => {
  const response = await github('copilot_internal/user', signal);

  if (response.status === 401) throw new GithubFailure('signed-out');

  if (!response.ok) throw new GithubFailure('other');

  const parsed = CopilotUserSchema.safeParse(await response.json());

  return parsed.success
    ? (parsed.data.organization_list ?? []).flatMap(({ login }) =>
        LOGIN.test(login) ? [login] : [],
      )
    : [];
};

// Only an owner or billing manager's login reads an organization's billing.
const billingReadable = async (github: GithubFetch, login: string, signal?: AbortSignal) =>
  (
    await github(
      `organizations/${encodeURIComponent(login)}/settings/billing/usage/summary?product=Copilot`,
      signal,
    )
  ).ok;

const listOrganizations = async (github: GithubFetch, signal?: AbortSignal) => {
  const logins = (await seatOrganizations(github, signal)).slice(0, 20);

  return Promise.all(
    logins.map(async (login) => ({
      login,
      readable: await billingReadable(github, login, signal).catch(() => false),
    })),
  );
};

const githubState = (error: unknown) =>
  error instanceof GithubFailure && error.kind === 'signed-out' ? 'signed-out' : 'unavailable';

/** Where Copilot's usage can come from, read live with the owner's GitHub CLI login. */
export const copilotUsageSources = async (
  path: string,
  github: GithubFetch,
  signal?: AbortSignal,
): Promise<CopilotUsageSources> => {
  const organization = await readCopilotOrganization(path);

  try {
    return {
      organization,
      github: 'ready',
      organizations: await listOrganizations(github, signal),
    };
  } catch (error) {
    return { organization, github: githubState(error), organizations: [] };
  }
};
