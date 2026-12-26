import { expect, test } from 'bun:test';
import { join } from 'node:path';

import type { WslCall } from './command';
import { createLinuxUser, LinuxUserSchema, suggestedLinuxName } from './linux-user';
import { runScript } from './script';
import { standInDistro } from './stand-in.fixture';
import { withDefaultUser } from './wsl-conf';

test('suggests a Linux name from the Windows one', () => {
  expect(suggestedLinuxName('Zoë Smith')).toBe('zoesmith');
  expect(suggestedLinuxName('42-Sam')).toBe('sam');
  expect(suggestedLinuxName('山田')).toBe('');
  expect(
    LinuxUserSchema.safeParse({ name: suggestedLinuxName('A'.repeat(60)), password: 'p' }).success,
  ).toBe(true);
});

test('takes only names useradd does, and passwords of one line', () => {
  const accepts = (user: { name: string; password: string }) =>
    LinuxUserSchema.safeParse(user).success;

  expect(accepts({ name: 'sam', password: ' "\'$\\ é' })).toBe(true);

  for (const name of ['', 'Sam', '1sam', '-sam', 'sam smith', 'sam:x', 'root\n']) {
    expect(accepts({ name, password: 'secret' })).toBe(false);
  }

  for (const password of ['', 'a\nroot:b', 'a\r']) {
    expect(accepts({ name: 'sam', password })).toBe(false);
  }
});

test('a value reaches a script as it was typed', async () => {
  const distro = await standInDistro();

  try {
    const values = [` it's "$HOME" \`id\` \\n é`, '-n'];

    const { stdout } = await runScript(
      distro.wsl,
      { distro: 'Ubuntu' },
      { body: `printf '%s|' "$@"`, values, timeoutMs: 10_000 },
    );

    expect(stdout.split('|')).toEqual([...values, '']);
  } finally {
    await distro.remove();
  }
});

test('the first user may administer the distro where it has a group for that', async () => {
  for (const [group, groups] of [
    ['wheel', '--groups wheel '],
    ['staff', ''],
  ] as const) {
    const distro = await standInDistro({
      getent: `[ "$2" = ${group} ]`,
      useradd: 'echo "$*" >"$HOME/useradd"',
      chpasswd: 'cat >"$HOME/chpasswd"',
    });

    const conf = join(distro.root, 'wsl.conf');

    const wsl = {
      ...distro.wsl,
      run: ({ input, ...call }: WslCall) => {
        if (typeof input !== 'string') throw new Error('Expected a script.');

        return distro.wsl.run({ ...call, input: input.replaceAll('/etc/wsl.conf', conf) });
      },
    };

    try {
      await createLinuxUser(wsl, 'Debian', { name: 'sam', password: 'p w' });
      expect(await Bun.file(join(distro.home, 'useradd')).text()).toBe(
        `--uid 1000 --create-home --shell /bin/bash ${groups}sam\n`,
      );
      expect(await Bun.file(join(distro.home, 'chpasswd')).text()).toBe('sam:p w\n');
      expect(await Bun.file(conf).text()).toBe('[user]\ndefault=sam\n');
    } finally {
      await distro.remove();
    }
  }
});

test('sets the default user and keeps the rest of wsl.conf', () => {
  expect(withDefaultUser('', 'sam')).toBe('[user]\ndefault=sam\n');
  expect(withDefaultUser('[boot]\nsystemd=true\n', 'sam')).toBe(
    '[boot]\nsystemd=true\n\n[user]\ndefault=sam\n',
  );
  expect(withDefaultUser('[user]\n# who\ndefault = root\n\n[other]\ndefault=1\n', 'sam')).toBe(
    '[user]\ndefault=sam\n# who\n\n[other]\ndefault=1\n',
  );
});
