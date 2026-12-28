import { expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { forgetGonePasswords, hasPassword, passwordOf } from './passwords';

const vm = (name: string) => ({
  name,
  folder: `/work/${name}`,
  running: true,
  clone: true,
  network: 'internet',
  image: 'base',
  desktop: false,
});

it('forgets a gone VM’s password when two VMs are made at once', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'visor-vm-passwords-'));
  const none = async () => [];

  try {
    await passwordOf(vm('gone'), profile);
    await forgetGonePasswords(profile, async () => {
      await forgetGonePasswords(profile, none);

      return none();
    });

    expect(await hasPassword(profile, vm('gone'))).toBe(false);
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});

it('keeps every password while devvm can’t say which VMs there are', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'visor-vm-passwords-'));

  const unsure = async (_signal?: AbortSignal, { whole = false } = {}) => {
    if (whole) throw new Error('devvm can’t read one.');

    return [];
  };

  try {
    await passwordOf(vm('unread'), profile);
    await expect(forgetGonePasswords(profile, unsure)).rejects.toThrow('can’t read one');

    expect(await hasPassword(profile, vm('unread'))).toBe(true);
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});

it('forgets the password of a VM that is gone, and nothing else', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'visor-vm-passwords-'));
  const [kept, gone] = [vm('kept'), vm('gone')];

  try {
    await forgetGonePasswords(profile, async () => []);

    const password = await passwordOf(kept, profile);

    await passwordOf(gone, profile);
    await Bun.write(join(profile, 'vm-visors', 'chats.json'), '{}');
    await forgetGonePasswords(profile, async () => [kept]);

    expect(await passwordOf(kept, profile)).toBe(password);
    expect(await hasPassword(profile, gone)).toBe(false);
    expect(await Bun.file(join(profile, 'vm-visors', 'chats.json')).exists()).toBe(true);
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});
