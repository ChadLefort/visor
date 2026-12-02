import type { CredentialStore } from '@earendil-works/pi-ai';
import { getLogger } from '@logtape/logtape';
import type { ProviderUsageAccount } from '@visor/shared/models/provider-usage';
import { PROVIDER_ID } from 'pi-antigravity-acp-provider/src/models.ts';

import { agentEnvironment } from './provider';
import { AgyUsageSchema, quotaAccount, quotaFailure } from './quota';

const logger = getLogger(['visor', 'antigravity']);

const USAGE_TIMEOUT_MS = 30_000;

export const hasAntigravityLogin = async (store: Pick<CredentialStore, 'list'>) => {
  try {
    return (await store.list()).some(
      ({ providerId, type }) => providerId === PROVIDER_ID && type === 'oauth',
    );
  } catch {
    return false;
  }
};

const parsed = (output: string) => {
  try {
    return AgyUsageSchema.safeParse(JSON.parse(output)).data;
  } catch {
    return undefined;
  }
};

const runUsage = async (agy: string, signal: AbortSignal) => {
  const child = Bun.spawn([agy, 'usage', '--json'], {
    env: agentEnvironment(),
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: USAGE_TIMEOUT_MS,
    signal,
  });

  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return { stdout, stderr, code, killed: child.signalCode !== null };
};

export const readAntigravityUsage = async (
  store: Pick<CredentialStore, 'list'>,
  signal: AbortSignal,
  agy: () => string | undefined,
): Promise<ProviderUsageAccount | null> => {
  if (!(await hasAntigravityLogin(store))) return null;

  const command = agy();

  if (!command) {
    logger.warning("Antigravity's CLI isn't installed, so its usage can't be read.");

    return quotaFailure('needs-cli', new Date());
  }

  const { stdout, stderr, code, killed } = await runUsage(command, signal);

  signal.throwIfAborted();

  const usage = parsed(stdout);

  if (usage?.status === 'SUCCESS' && usage.command) {
    return quotaAccount(usage.command.data.groups, new Date());
  }

  logger.warning("Antigravity's CLI couldn't read usage (exit {code}): {stderr}", {
    code,
    status: usage?.status,
    stderr: stderr.trim(),
  });

  if (killed) return quotaFailure('timeout', new Date());

  return quotaFailure(usage ? 'provider-error' : 'needs-cli', new Date());
};
