import { afterEach, expect, it } from 'bun:test';

import { session } from '~/server/database/schema';

import { createLocalFixture } from '../local.fixture';
import { handleLinkedSignIn } from './linked-sign-in-route';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const fixture = async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  return f;
};

const open = (origin: string, claim: string) =>
  new Request(`${origin}/api/auth/linked?claim=${claim}`, { method: 'GET' });

it('signs the owner in once with a linked claim, and only with a password set', async () => {
  const f = await fixture();
  const local = await f.login();

  // Without a password a linked sign-in would open what only this computer may.
  const early = await handleLinkedSignIn(open(f.origin, f.auth.issueLinkedClaim()), f.auth);

  expect(early.headers.getSetCookie()).toEqual([]);

  await f.auth.setPassword(local.headers, 'fixture-linked-password');

  const claim = f.auth.issueLinkedClaim();
  const signed = await handleLinkedSignIn(open(f.origin, claim), f.auth);

  expect(signed.status).toBe(303);
  expect(signed.headers.get('location')).toBe('/');

  const cookies = new Headers({
    cookie: signed.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; '),
  });

  expect(await f.auth.session(cookies)).not.toBeNull();

  const again = await handleLinkedSignIn(open(f.origin, claim), f.auth);

  expect(again.headers.getSetCookie()).toEqual([]);
  expect((await handleLinkedSignIn(open(f.origin, 'not-a-claim'), f.auth)).status).toBe(303);

  const landing = (next: string) =>
    handleLinkedSignIn(
      new Request(
        `${f.origin}/api/auth/linked?claim=${f.auth.issueLinkedClaim()}&next=${encodeURIComponent(next)}`,
      ),
      f.auth,
    ).then((response) => response.headers.get('location'));

  expect(await landing('/chat/chat-1')).toBe('/chat/chat-1');
  expect(await landing('//evil.example.com')).toBe('/');
  expect(await landing('//evil')).toBe('/');
  expect(await landing('https://evil.example.com')).toBe('/');
});

it('shares the owner’s name and password hash, and takes only a real hash', async () => {
  const f = await fixture();
  const local = await f.login();
  const fields = f.auth.linkedFields();

  expect(await fields.password.read()).toBeUndefined();
  await f.auth.setPassword(local.headers, 'fixture-linked-password');

  const hash = await fields.password.read();

  expect(hash).toEqual({ hash: expect.stringMatching(/^[0-9a-f]{32}:[0-9a-f]{128}$/) });
  await expect(fields.password.write('not a hash')).rejects.toThrow('hash');
  await expect(fields.password.write({ hash: 'not a hash' })).rejects.toThrow('hash');
  expect(await fields.password.read()).toEqual(hash);

  await expect(fields.name.write(7)).rejects.toThrow('text');
  await expect(fields.photo.write(7)).rejects.toThrow('base64');
  await fields.name.write('Linked Owner');
  expect(await fields.name.read()).toBe('Linked Owner');
});

it('redeems no linked claim minted before the password changes here or on a linked instance', async () => {
  const f = await fixture();
  const local = await f.login();
  const fields = f.auth.linkedFields();
  const sessionCount = () => f.store.db.select({ id: session.id }).from(session).all().length;

  await f.auth.setPassword(local.headers, 'fixture-linked-password');

  const redeemAfter = async (revoke: () => Promise<unknown>) => {
    const claim = f.auth.issueLinkedClaim();

    await revoke();

    const sessionsBefore = sessionCount();

    expect((await f.auth.redeemLinkedClaim(new Headers(), claim)).status).toBe(401);
    expect(sessionCount()).toBe(sessionsBefore);
  };

  await redeemAfter(() =>
    f.auth.changePassword(local.headers, 'fixture-linked-password', 'fixture-next-password'),
  );

  const changedHere = (await fields.password.read()) as { hash: string; changed: number };

  await redeemAfter(() =>
    fields.password.write({ ...changedHere, changed: changedHere.changed + 1 }, changedHere),
  );
  expect((await f.auth.redeemLinkedClaim(new Headers(), f.auth.issueLinkedClaim())).status).toBe(
    200,
  );
});
