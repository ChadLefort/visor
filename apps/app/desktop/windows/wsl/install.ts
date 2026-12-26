import { mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { terminalPackageName } from '@visor/shared/build/terminal-package.node';
import { saveHashed } from '@visor/shared/files/save-hashed.node';
import { GITHUB } from '@visor/shared/site';

import type { Wsl, WslCall } from './command';
import type { DistroReady } from './inspect';
import { buildFolder, BUILDS } from './linux-build';
import type { LinuxBuild } from './linux-build';
import { WslProblem, wslProblem } from './problem';
import { inDistro, runScript } from './script';

const SCRIPT_MS = 60_000;
const UNPACK_MS = 10 * 60_000;

type InstallOptions = {
  wsl: Wsl;
  target: DistroReady;
  build: LinuxBuild;
  downloads: string;
  onProgress: (progress: number) => void;
  signal: AbortSignal;
  download?: typeof fetch;
};

type DownloadOptions = Required<Omit<InstallOptions, 'wsl'>>;

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

const hashOf = async (path: string) => {
  const file = Bun.file(path);

  if (!(await file.exists())) return undefined;

  const hasher = new Bun.CryptoHasher('sha256');

  for await (const chunk of file.stream()) hasher.update(chunk);

  return hasher.digest('hex');
};

const wholePercents = (total: number, onProgress: (progress: number) => void) => {
  let last = -1;

  return (bytes: number) => {
    const percent = Math.floor((bytes / total) * 100);

    if (!total || percent === last) return;

    last = percent;
    onProgress(percent / 100);
  };
};

const request = async (url: string, { download, signal }: DownloadOptions) => {
  const response = await download(url, { signal }).catch((error: unknown) => {
    signal.throwIfAborted();

    throw new WslProblem('offline', reason(error));
  });

  if (!response.ok) throw new WslProblem('download-failed', `${response.status} from ${url}`);

  return response;
};

// oxlint-disable-next-line visor/comments -- a virus scanner on Windows can hold a new file for a moment
/** Leaves what it can't remove: that must not fail an install, or hide why one failed. */
const removeLeftover = (path: string) => rm(path, { force: true }).catch(() => {});

const downloadBuild = async (options: DownloadOptions, name: string) => {
  const { target, build, downloads, onProgress, signal } = options;
  const path = join(downloads, name);
  const part = `${path}.part`;

  await mkdir(downloads, { recursive: true });

  try {
    const response = await request(
      `${GITHUB}/releases/download/v${build.version}/${name}`,
      options,
    );

    const size = Number(response.headers.get('content-length'));

    const sha256 = await saveHashed(response, part, wholePercents(size, onProgress)).catch(
      (error: unknown) => {
        signal.throwIfAborted();

        throw new WslProblem('download-failed', reason(error));
      },
    );

    if (sha256 !== build.sha256[target.arch]) {
      throw new WslProblem('wrong-download', `${name} is ${sha256}`);
    }

    await rename(part, path);
  } finally {
    await removeLeftover(part);
  }
};

const unpackBuild = async ({ wsl, target, build, signal }: InstallOptions, path: string) => {
  const step = async (result: ReturnType<Wsl['run']>) => {
    const done = await result;

    if (done.exitCode !== 0) throw wslProblem(done, 'unpack-failed');
  };

  await step(
    runScript(wsl, target, {
      body: `mkdir -p "${BUILDS}" && cd "${BUILDS}" && rm -rf .next && mkdir .next`,
      timeoutMs: SCRIPT_MS,
      signal,
    }),
  );

  const next = `${target.home}/${BUILDS}/.next`;

  const unpack: WslCall = {
    args: inDistro(target, 'tar', '-xzf', '-', '--strip-components=1', '-C', next),
    input: Bun.file(path),
    timeoutMs: UNPACK_MS,
    signal,
  };

  await step(wsl.run(unpack));

  await step(
    runScript(wsl, target, {
      body: `cd "${BUILDS}" && sync && mv .next "$1"`,
      values: [buildFolder(build, target.arch)],
      timeoutMs: SCRIPT_MS,
      signal,
    }),
  );
};

// oxlint-disable-next-line visor/comments -- a new distro may have no curl, wget or certificates
/**
 * Downloads on the Windows side and unpacks in the distro. A file already in `downloads` is used, and
 * stays for the next distro.
 */
export const installBuild = async (options: InstallOptions) => {
  const { target, build, downloads } = options;
  const name = terminalPackageName(build.version, `linux-${target.arch}`);
  const path = join(downloads, name);

  if ((await hashOf(path)) === build.sha256[target.arch]) {
    await unpackBuild(options, path);

    return;
  }

  try {
    await downloadBuild({ download: fetch, ...options }, name);
    await unpackBuild(options, path);
  } finally {
    await removeLeftover(path);
  }
};

const REMOVE = `
own=$1
shift
(cd "${BUILDS}" && rm -rf -- "$@") || exit
link=.local/bin/visor
linked=$(readlink "$link")
[ -e "$link" ] || case $linked in
  "$HOME/${BUILDS}"/*) ln -sf "$HOME/${BUILDS}/$own/\${linked#"$HOME/${BUILDS}"/*/}" "$link" ;;
esac
`;

// oxlint-disable-next-line visor/comments -- Setup's "Use in Terminal too" links ~/.local/bin/visor to the build that was running then
/** Points that link at `own` when it was to one of the removed builds. */
export const removeBuilds = async (
  { wsl, target, signal }: Pick<InstallOptions, 'wsl' | 'target' | 'signal'>,
  { own, outdated }: { own: string; outdated: string[] },
) => {
  if (!outdated.length) return;

  const result = await runScript(wsl, target, {
    body: REMOVE,
    values: [own, ...outdated],
    timeoutMs: SCRIPT_MS,
    signal,
  });

  if (result.exitCode !== 0) throw wslProblem(result, 'start-failed');
};
