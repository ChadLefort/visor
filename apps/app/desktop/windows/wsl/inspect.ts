import { isPlainArgument } from './command';
import type { Wsl, WslResult } from './command';
import { BUILDS } from './linux-build';
import type { LinuxArch } from './linux-build';
import { WslProblem, wslProblem } from './problem';
import { runScript } from './script';
import type { LinuxAccount } from './script';
import { isWslOutdated } from './version';

export type DistroReady = {
  kind: 'ready';
  distro: string;
  user: string;
  home: string;
  arch: LinuxArch;
  builds: string[];
  network: { mirrored: boolean; avahi: boolean };
};

const COLD_START_MS = 90_000;

export const FIRST_USER_ID = 1000;

const ARCH: Partial<Record<string, LinuxArch>> = { x86_64: 'x64', aarch64: 'arm64' };

const LOOK = `
echo "uid=$(id -u)"
echo "user=$(id -un)"
echo "home=$HOME"
echo "machine=$(uname -m)"
echo "libc=$(getconf GNU_LIBC_VERSION 2>/dev/null)"
echo "network=$(wslinfo --networking-mode 2>/dev/null)"
echo "avahi=$(command -v avahi-publish)"
echo "person=$(getent passwd ${FIRST_USER_ID} | cut -d: -f1)"
for tool in git tar gzip; do command -v "$tool" >/dev/null 2>&1 || echo "missing=$tool"; done
for build in "${BUILDS}"/*/; do [ ! -d "$build" ] || echo "build=$(basename "$build")"; done
`;

const valuesIn = ({ stdout }: WslResult) => {
  const found = new Map<string, string[]>();

  for (const line of stdout.split('\n')) {
    const [, key, value] = /^(\w+)=(.+)$/.exec(line.trim()) ?? [];

    if (key && value) found.set(key, [...(found.get(key) ?? []), value]);
  }

  return (key: string) => found.get(key) ?? [];
};

const look = async (wsl: Wsl, account: LinuxAccount) => {
  const result = await runScript(wsl, account, { body: LOOK, timeoutMs: COLD_START_MS });
  const values = valuesIn(result);
  const [uid] = values('uid');
  const [user] = values('user');
  const [home] = values('home');

  if (result.exitCode !== 0 || !uid || !user || !home) {
    const outdated = result.stdout.includes('E_UNEXPECTED') && (await isWslOutdated(wsl));

    throw wslProblem(result, outdated ? 'wsl-outdated' : 'distro-failed');
  }

  const [machine = 'an unknown processor'] = values('machine');
  const arch = ARCH[machine];

  if (!arch) throw new WslProblem('unsupported-distro', machine);

  if (!values('libc').length) throw new WslProblem('unsupported-distro', 'no glibc');

  if (!isPlainArgument(home)) throw new WslProblem('unsupported-distro', home);

  return {
    root: uid === '0',
    person: values('person')[0],
    missing: values('missing'),
    ready: {
      distro: account.distro,
      user,
      home,
      arch,
      builds: values('build'),
      network: { mirrored: values('network')[0] === 'mirrored', avahi: values('avahi').length > 0 },
    },
  };
};

// oxlint-disable-next-line visor/comments -- WSL opens an imported or brand new distro as root
/** Never root: such a distro is used as its first ordinary user, and one without any needs a user. */
export const inspectDistro = async (
  wsl: Wsl,
  distro: string,
): Promise<DistroReady | { kind: 'needs-user' }> => {
  const opened = await look(wsl, { distro });

  if (opened.root && !opened.person) return { kind: 'needs-user' };

  const { missing, ready } = opened.root
    ? await look(wsl, { distro, user: opened.person })
    : opened;

  if (missing.length) throw new WslProblem('tools-missing', missing.join(', '));

  return { kind: 'ready', ...ready };
};
