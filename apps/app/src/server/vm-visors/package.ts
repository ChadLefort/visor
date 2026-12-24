import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { knownCommit } from '@visor/shared/build/build-version';
import { bunExecutable } from '@visor/shared/build/bun-executable.node';
import { terminalPackageName } from '@visor/shared/build/terminal-package.node';
import { RequestError } from '@visor/shared/responses';
import { GITHUB } from '@visor/shared/site';
import * as z from 'zod/mini';

import { capture } from '~/lib/processes/capture';
import { builtFrom } from '~/server/runtime/build-version';
import { startupBuild } from '~/server/runtime/startup-timing';
import { lastWords } from '~/server/vms/last-words';

import { vmPackagePath, vmPackageRecordPath } from './paths';

const TIMEOUT_MS = 1_800_000;

const RecordSchema = z.object({ build: z.string(), sha256: z.string() });

const PUBLISHED = /^# (\S+)\n([0-9a-f]{64}) /;

export type VmPackage = { path: string; version: string };

type Pack = (options: { checkout: string; profile: string; build: string }) => Promise<void>;

const packCheckout: Pack = async ({ checkout, profile, build }) => {
  const { ok, stderr } = await capture(
    [bunExecutable(), 'desktop/terminal-package/pack.ts', profile, build],
    { cwd: join(checkout, 'apps/app'), timeout: TIMEOUT_MS },
  );

  if (!ok) {
    throw new RequestError(
      'unavailable',
      `Visor couldn’t pack its copy for VMs: ${lastWords(stderr) || 'it was stopped.'} Try again.`,
    );
  }
};

const buildOf = async (checkout: string | undefined) =>
  startupBuild() ?? (checkout ? builtFrom(join(checkout, 'apps/app/dist')) : 'from source');

const sourceOf = (build: string) => knownCommit(build)?.replace(/-dirty$/, '') ?? build;

const refused = (reason: string) =>
  new RequestError('unavailable', `Visor couldn’t download its copy for VMs: ${reason}`);

const noCopy = () =>
  refused(
    'this build has none. If you built the app yourself, run bun run desktop:install in its checkout again.',
  );

const releaseFile = async (download: typeof fetch, url: string) => {
  const response = await download(url, { signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => {
    throw refused('GitHub didn’t answer. Check your connection and try again.');
  });

  if (response.status === 404) throw noCopy();

  if (!response.ok) throw refused(`GitHub answered ${response.status}. Try again later.`);

  return response;
};

const save = async (response: Response, path: string) => {
  const hasher = new Bun.CryptoHasher('sha256');
  const sink = Bun.file(path).writer();

  try {
    for await (const chunk of response.body ?? []) {
      hasher.update(chunk);
      await sink.write(chunk);
      await sink.flush();
    }
  } catch {
    throw refused('the connection was lost. Try again.');
  } finally {
    await sink.end();
  }

  return hasher.digest('hex');
};

const findRelease = async (download: typeof fetch, build: string) => {
  const version = build.split(' ')[0] ?? '';
  const name = terminalPackageName(version, process.arch === 'arm64' ? 'linux-arm64' : 'linux-x64');
  const url = `${GITHUB}/releases/download/v${version}/${name}`;
  const checksum = await (await releaseFile(download, `${url}.sha256`)).text();
  const [, commit = '', published] = PUBLISHED.exec(checksum) ?? [];

  // oxlint-disable-next-line visor/comments -- an app built from another commit than its release has the same version
  if (sourceOf(commit) !== sourceOf(build)) throw noCopy();

  return { url, published };
};

const downloadRelease = async (download: typeof fetch, build: string, profile: string) => {
  const { url, published } = await findRelease(download, build);
  const path = vmPackagePath(profile);
  const part = `${path}.part`;

  await mkdir(dirname(path), { recursive: true, mode: 0o700 });

  try {
    const sha256 = await save(await releaseFile(download, url), part);

    if (sha256 !== published) throw refused('it didn’t match its published checksum. Try again.');

    await rename(part, path);
    await Bun.write(vmPackageRecordPath(profile), JSON.stringify({ build, sha256 }));
  } finally {
    await rm(part, { force: true });
  }
};

type Options = {
  profile: string;
  checkout: string | undefined;
  build?: string;
  download?: typeof fetch;
  pack?: Pack;
};

export const createVmPackage = ({
  profile,
  checkout,
  build,
  download = fetch,
  pack = packCheckout,
}: Options) => {
  const running = Promise.resolve(build ?? buildOf(checkout));
  let getting: Promise<VmPackage> | undefined;

  const held = async (): Promise<VmPackage | undefined> => {
    const file = Bun.file(vmPackageRecordPath(profile));
    const record = RecordSchema.safeParse(await file.json().catch(() => undefined)).data;

    return record && sourceOf(record.build) === sourceOf(await running)
      ? { path: vmPackagePath(profile), version: record.sha256 }
      : undefined;
  };

  const make = async () => {
    const known = await held();

    if (known) return known;

    if (checkout) await pack({ checkout, profile, build: await running });
    else await downloadRelease(download, await running, profile);

    const made = await held();

    if (!made) throw new RequestError('unavailable', 'Visor’s copy for VMs is missing.');

    return made;
  };

  return {
    held,
    found: async () => {
      if (!checkout && !(await held())) await findRelease(download, await running);
    },
    get: () =>
      (getting ??= make().finally(() => {
        getting = undefined;
      })),
  };
};

export type VmPackages = ReturnType<typeof createVmPackage>;
