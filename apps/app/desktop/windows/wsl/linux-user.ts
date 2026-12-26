import * as z from 'zod/mini';

import type { Wsl } from './command';
import { FIRST_USER_ID } from './inspect';
import { wslProblem } from './problem';
import { runScript } from './script';
import { withDefaultUser } from './wsl-conf';

const MAX_NAME = 32;

export const LinuxUserSchema = z.object({
  name: z.string().check(z.maxLength(MAX_NAME), z.regex(/^[a-z_][a-z0-9_-]*$/)),
  password: z.string().check(z.regex(/^[^\r\n\0]+$/)),
});

export type LinuxUser = z.infer<typeof LinuxUserSchema>;

export const suggestedLinuxName = (windowsName: string) =>
  windowsName
    .normalize('NFKD')
    .toLowerCase()
    .replaceAll(/[^a-z0-9_-]/g, '')
    .replace(/^[^a-z_]+/, '')
    .slice(0, MAX_NAME);

const MAKE_USER = `
groups=
for group in sudo wheel; do
  if getent group "$group" >/dev/null; then groups=$group; break; fi
done
useradd --uid ${FIRST_USER_ID} --create-home --shell /bin/bash \${groups:+--groups "$groups"} "$1" || exit
if ! printf '%s:%s\\n' "$1" "$2" | chpasswd; then
  userdel --remove "$1"
  exit 1
fi
printf '%s' "$3" >/etc/wsl.conf
`;

const TIMEOUT_MS = 60_000;

export const createLinuxUser = async (wsl: Wsl, distro: string, { name, password }: LinuxUser) => {
  const root = { distro, user: 'root' };

  const conf = await runScript(wsl, root, {
    body: '[ ! -e /etc/wsl.conf ] || cat /etc/wsl.conf',
    timeoutMs: TIMEOUT_MS,
  });

  if (conf.exitCode !== 0) throw wslProblem(conf, 'user-failed');

  const made = await runScript(wsl, root, {
    body: MAKE_USER,
    values: [name, password, withDefaultUser(conf.stdout, name)],
    timeoutMs: TIMEOUT_MS,
  });

  if (made.exitCode !== 0) throw wslProblem(made, 'user-failed');
};
