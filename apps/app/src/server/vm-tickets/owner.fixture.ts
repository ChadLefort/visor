import { spyOn } from 'bun:test';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { createLocalFixture } from '~/server/auth/local.fixture';
import { profilePaths } from '~/server/database/profile-paths';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { context, MAC_FLOW } from '~/server/orchestration/peer-runs.fixture';
import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  openFixtureApplication,
  seedProjects,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createSettingsRepository } from '~/server/settings/repository';
import type { VmVisor } from '~/server/vm-runs/vm-visor.fixture';
import { passwordOf } from '~/server/vm-visors/passwords';
import { vmStartsPath } from '~/server/vm-visors/paths';

import { createTicketGrants } from './grants';

const closers: (() => Promise<void>)[] = [];

export const closeOwners = async () => {
  for (const close of closers.splice(0).toReversed()) await close();
};

// oxlint-disable-next-line visor/comments -- devvm never runs in tests, and the `visor` CLI is what runs it
/** A `visor` CLI that writes down each branch it's told to send, and takes a moment over it. */
const standInCli = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-vm-tickets-cli-'));
  const cli = join(root, 'visor');
  const log = join(root, 'log');
  const before = process.env.VISOR_CLI_PATH;

  await Bun.write(
    cli,
    `#!/bin/sh
cat > /dev/null
[ "$2" != fetch ] || { echo '{"ok":true,"result":{"repos":[],"branches":[]}}'; exit 0; }
[ "$2" = send ] || { echo '{"ok":false,"error":"Not here."}'; exit 0; }
echo begin >> '${log}'
sleep 0.05
echo end >> '${log}'
[ ! -e '${root}/broken' ] || { echo '{"ok":false,"error":"The VM has no room."}'; exit 0; }
echo '{"ok":true,"result":{"commit":"${'a'.repeat(40)}"}}'
`,
  );
  await chmod(cli, 0o755);
  process.env.VISOR_CLI_PATH = cli;

  closers.push(async () => {
    if (before === undefined) delete process.env.VISOR_CLI_PATH;
    else process.env.VISOR_CLI_PATH = before;

    await rm(root, { recursive: true, force: true });
  });

  return {
    sends: async () => {
      const file = Bun.file(log);

      return (await file.exists()) ? (await file.text()).trim().split('\n') : [];
    },
    break: () => Bun.write(join(root, 'broken'), ''),
    mend: () => Bun.file(join(root, 'broken')).delete(),
  };
};

export const openOwner = async (folder: string, vm: VmVisor) => {
  const local = await createLocalFixture();

  closers.push(local.close);

  const cli = await standInCli();
  const settings = await createSettingsRepository(local.store);
  const { settings: current, revision } = await settings.read();

  closers.push(async () => settings.close());
  await settings.update({
    revision,
    settings: {
      ...current,
      workflows: [MAC_FLOW],
      jiraProjects: { PROJ: [folder] },
      jiraWorkflows: { PROJ: MAC_FLOW.id },
    },
  });

  const config = { ...loadConfig({ PUBLIC_ORIGIN: local.origin }), database: local.database };
  const storage = new MemoryStorage();
  const secrets = createMemorySecretRows();

  spyOn(storage, 'close').mockResolvedValue(undefined);

  const open = () =>
    openFixtureApplication({
      config,
      storage,
      modelOptions: createFixtureModels().options,
      owner: local.owner,
      settings,
      secrets,
      vmVisors: vm.outside,
      transferDirectory: local.root,
    });

  for (const made of (await vm.outside.vms?.()) ?? []) {
    await passwordOf(made, profilePaths(config.database).root);
  }

  let app: Application = await open();

  closers.push(() => app.close());
  await seedProjects(app, [folder]);
  await app.projects.editProject({
    path: folder,
    name: 'Site',
    color: 'default',
    icon: 'auto',
    vm: folder,
  });

  const grants = () =>
    createTicketGrants({ harness: () => app.harness, root: () => app.root, context });

  return {
    get app() {
      return app;
    },
    cli,
    owner: local.owner,
    grant: async (key: string) => (await grants().all())[key],
    publish: (key: string, branch: string, pull: string) =>
      grants().change(key, (grant) => {
        grant.branches.push({ name: branch, tip: 'a'.repeat(40), pull });
      }),
    listed: async (key: string) => {
      const { open: chats } = await app.vmVisors.listed();

      return chats.find((chat) => chat.key === key);
    },
    waiting: () =>
      Bun.file(vmStartsPath(profilePaths(config.database).root))
        .json()
        .then((saved: object) => Object.keys(saved)),
    post: (key: string, path: string, body: object) =>
      app.vmVisors.forward(
        new Request(`http://visor/api/tickets/${key}/${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
        key,
      ),
    quit: () => app.close(),
    comeBack: async () => {
      app = await open();
    },
  };
};
