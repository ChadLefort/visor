import type { Platform } from './profile-files.node';

export const accountLookupCommand = (platform: Platform, uid: number) =>
  platform === 'darwin'
    ? ['/usr/bin/dscacheutil', '-q', 'user', '-a', 'uid', String(uid)]
    : ['/usr/bin/getent', 'passwd', String(uid)];

export const parseAccount = (platform: Platform, stdout: string, uid: number) => {
  const lines = stdout.trim().split('\n');

  if (platform === 'linux') {
    const fields = lines[0]?.split(':');

    return lines.length === 1 && fields?.length === 7 && fields[2] === String(uid)
      ? { username: fields[0], home: fields[5], shell: fields[6] }
      : undefined;
  }

  const field = (name: string) => {
    const found = lines.filter((line) => line.startsWith(`${name}: `));

    return found.length === 1 ? found[0]?.slice(name.length + 2) : undefined;
  };

  return field('uid') === String(uid)
    ? { username: field('name'), home: field('dir'), shell: field('shell') }
    : undefined;
};
