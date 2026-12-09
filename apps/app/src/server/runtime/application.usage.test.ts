import { afterEach, expect, test } from 'bun:test';
import { chmod, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { configure } from '@earendil-works/pi-durable';
import { PROVIDER_USAGE_PROTOCOL_VERSION } from '@visor/shared/models/provider-usage';
import type { ProviderUsageAccount } from '@visor/shared/models/provider-usage';
import { eventually } from '@visor/testing/eventually.fixture';

import { createAuthFixture } from '~/server/auth/auth.fixture';
import { createSettingsRepository } from '~/server/settings/repository';
import type { SettingsRepository } from '~/server/settings/repository';
import { BoardDoc } from '~/server/workflow/documents';

import type { Application } from './application';
import { createFixtureModels, openFixtureApplication } from './application.fixture';
import { loadConfig } from './config.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const until = (read: () => Promise<boolean>) =>
  eventually(read, { interval: 10, message: 'Fixture usage did not settle.' });

const account = (family: string, percentage: number): ProviderUsageAccount => ({
  label: family === 'openai' ? 'OpenAI' : 'Codex',
  credentialSource: 'pi',
  status: 'success',
  observedAt: '2026-01-01T00:00:00.000Z',
  cacheAgeMs: 0,
  stale: false,
  limits: [
    {
      label: '5-hour limit',
      kind: 'window',
      percentage,
      percentageMeaning: 'used',
      resetLabel: null,
      resetAt: null,
    },
  ],
});

// The fixture protocol never accesses a credential source or a model provider.
const executable = async (path: string, percentage: number) => {
  await writeFile(
    path,
    `#!${process.execPath} --no-env-file\n
    if (JSON.stringify(process.argv.slice(2)) !== '["--ai-usage-json"]') process.exit(2);
    const request = JSON.parse(await Bun.stdin.text());
    if (request.protocolVersion !== ${PROVIDER_USAGE_PROTOCOL_VERSION} || !['openai', 'openai-codex'].includes(request.family)) process.exit(3);
    const accounts = ${JSON.stringify({ openai: account('openai', percentage), 'openai-codex': account('openai-codex', percentage) })};
    process.stdout.write(JSON.stringify({ protocolVersion: ${PROVIDER_USAGE_PROTOCOL_VERSION}, ok: true, family: request.family, account: accounts[request.family] }));
  `,
  );
  await chmod(path, 0o700);

  return path;
};

type AuthFixture = Awaited<ReturnType<typeof createAuthFixture>>;

const usageReady = (app: Application) =>
  until(
    async () => (await app.conversations.snapshot('PROJ-1')).agent.providerUsage?.state === 'ready',
  );

const storeTicketModel = async (fixture: AuthFixture, provider: string) => {
  const prepared = await openFixtureApplication({
    config: loadConfig({
      JIRA_WORKSPACE: tmpdir(),
      VISOR_DATABASE: fixture.database,
    }),
    storage: await fixture.store.openStorage(),
    modelOptions: createFixtureModels().options,
  });

  cleanups.push(() => prepared.close());
  await prepared.jira.createTicket({
    key: 'PROJ-1',
    summary: 'Stored provider fixture',
    description: '',
  });
  await until(
    async () => (await prepared.conversations.snapshot('PROJ-1')).ticket.status === 'waiting',
  );
  await prepared.conversations.stop('PROJ-1');

  const board = await prepared.harness.snapshot(BoardDoc, prepared.root.id, BACKGROUND_CONTEXT);
  const id = board?.tickets['PROJ-1'];

  if (!id) throw new Error('Missing fixture task.');

  await prepared.harness.commit(
    (tx) => configure(tx, id, { model: { provider, modelId: 'stored-model' } }),
    BACKGROUND_CONTEXT,
  );
  await prepared.close();
};

const openWithoutDiscovery = async (
  fixture: AuthFixture,
  repository: SettingsRepository,
  cli: string,
) => {
  const discovery = { reads: 0 };

  const fail = () => {
    discovery.reads++;
    throw new Error('Model discovery must not initialize.');
  };

  process.env.VISOR_CLI_PATH = cli;
  cleanups.push(async () => {
    delete process.env.VISOR_CLI_PATH;
  });

  const app = await openFixtureApplication({
    config: loadConfig({ VISOR_DATABASE: fixture.database }),
    storage: await fixture.store.openStorage(),
    modelOptions: {
      createRuntime: fail,
      readGlobalSettings: fail,
      providerUsage: { transport: undefined },
    },
    settings: repository,
  });

  cleanups.push(() => app.close());

  return { app, discovery };
};

test.each(['openai', 'openai-codex'])(
  'a backend without models reads stored %s limits through visor without model discovery',
  async (provider) => {
    const fixture = await createAuthFixture();

    cleanups.push(fixture.close);

    const pid = await executable(join(dirname(fixture.database), 'pid'), 15);
    const repository = await createSettingsRepository(fixture.store);

    await storeTicketModel(fixture, provider);

    const { app, discovery } = await openWithoutDiscovery(fixture, repository, pid);

    expect((await app.conversations.snapshot('PROJ-1')).agent.providerUsage?.state).toBe('loading');
    await usageReady(app);

    const before = await app.harness.inspect(BACKGROUND_CONTEXT);
    const result = await app.conversations.snapshot('PROJ-1');

    expect(result.agent.providerUsage).toMatchObject({
      state: 'ready',
      providerId: provider,
      family: provider,
      label: 'Provider account limits',
    });
    expect(result.agent.providerUsage?.account?.limits[0]?.percentage).toBe(15);
    expect(result.ticket.status).toBe('waiting');
    expect((await app.models.modelsForTicket('PROJ-1')).models).toEqual([]);
    expect((await app.harness.inspect(BACKGROUND_CONTEXT)).submissions).toEqual(before.submissions);
    expect(discovery.reads).toBe(1);
  },
);
