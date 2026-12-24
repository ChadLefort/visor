import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import type { Vm } from '@visor/shared/vms/vm-protocol';

import { createApiHandler } from '~/server/api/api';
import { hashKey } from '~/server/auth/key-hash';
import { prepareLocalProfile } from '~/server/auth/profiles/prepared-profile';
import { createSecretRows } from '~/server/database/secret-rows';
import type { ApplicationModelsOptions } from '~/server/models/model-runtime';
import { openApplication } from '~/server/runtime/application';
import type { ApplicationOptions } from '~/server/runtime/options';
import { defaultSettings } from '~/server/settings/settings';
import type { Guest } from '~/server/vm-visors/guest';

import { demoCliCapabilities, demoCliInUse } from '../deploy';
import { createDemoDevices } from '../devices';
import { demoMdnsTools } from '../nearby';
import { sealedOverrides } from '../sealed';
import { demoManagedCli, demoRepositoryProvider } from '../workspace';
import { playVmCommands } from './vm-chat-story';

type VmVisors = NonNullable<ApplicationOptions['vmVisors']>;

type Options = {
  root: string;
  home: string;
  origin: string;
  models: () => ApplicationModelsOptions;
  vms: () => Promise<Vm[]>;
};

const prepareProfile = (inside: string, origin: string) =>
  prepareLocalProfile({
    database: join(inside, 'state.sqlite'),
    freshOwner: { username: 'owner', name: 'Chell Johnson' },
    device: {
      credential: join(inside, 'device.json'),
      identity: async () => ({ uid: process.getuid?.() ?? 0, device: hashKey(inside) }),
    },
    initialSettings: { ...defaultSettings(), origin },
  });

const requestTo =
  (api: ReturnType<typeof createApiHandler>, origin: string): Guest['request'] =>
  (path, init) =>
    api.fetch(
      new Request(`${origin}${path}`, {
        ...init,
        headers: { ...init?.headers, Host: new URL(origin).host, Origin: origin },
      }),
      '127.0.0.1',
    );

const openInside = async (folder: string, { root, home, origin, models }: Options) => {
  const inside = join(root, 'vms', crypto.randomUUID());

  await mkdir(inside, { recursive: true, mode: 0o700 });

  const profile = await prepareProfile(inside, origin);
  const { store, settings, auth, configuration: config } = profile;

  process.env.VISOR_VM_FOLDER = folder;
  process.env.VISOR_VM_COPY = '1';

  const app = await openApplication({
    config,
    settings,
    storage: await store.openStorage(),
    secrets: createSecretRows(store),
    owner: auth.owner,
    home,
    modelOptions: models(),
    managedCli: () => demoManagedCli(),
    cliCapabilities: demoCliCapabilities,
    cliInUse: demoCliInUse,
    repositoryProvider: demoRepositoryProvider,
    jiraReader: async () => [],
    devices: createDemoDevices(),
    devServers: async () => [],
    mdnsTools: demoMdnsTools,
    ...sealedOverrides({
      root: inside,
      home,
      database: store.path,
      playCommand: playVmCommands(folder),
    }),
  }).finally(() => {
    delete process.env.VISOR_VM_FOLDER;
    delete process.env.VISOR_VM_COPY;
  });

  auth.session = async () => ({
    owner: auth.owner,
    sessionId: 'demo',
    authSource: 'trusted-local',
  });

  const api = createApiHandler(app, config, auth);

  return {
    request: requestTo(api, origin),
    close: async () => {
      await api.close();
      await app.close();
      await profile.close();
    },
  };
};

export const createDemoVmVisors = (options: Options) => {
  const opened = new Map<string, ReturnType<typeof openInside>>();

  const visors: VmVisors = {
    vms: async () => [
      ...(await options.vms()),
      ...[...opened.keys()].map((folder) => ({
        name: folder.split('/').at(-1) ?? folder,
        folder,
        running: true,
        clone: true,
        network: 'allowlist',
        image: 'devvm-ubuntu:24.04',
        desktop: false,
      })),
    ],
    publish: async () => undefined,
    watch: () => ({ start: () => {}, close: () => {} }),
    open: async (folder) => {
      const opening = opened.get(folder) ?? openInside(folder, options);

      opened.set(folder, opening);

      const { request } = await opening;
      const { promise: exited, resolve } = Promise.withResolvers<number>();

      return { request, exited, close: () => resolve(0) };
    },
  };

  return {
    visors,
    close: async () => {
      for (const inside of opened.values()) await (await inside).close();
    },
  };
};
