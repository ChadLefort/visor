import { expect, test } from 'bun:test';

import { createSessionRechecks } from './rechecks';

const setup = () => {
  let now = 0;
  let signedIn = true;
  let asked = 0;
  const rechecks = createSessionRechecks(() => now);

  const ask = async () => {
    asked++;

    return signedIn;
  };

  return {
    rechecks,
    check: (request: Request) => rechecks.check(request, ask),
    asked: () => asked,
    later: (ms: number) => {
      now += ms;
    },
    signOut: () => {
      signedIn = false;
    },
  };
};

const get = () => new Request('http://localhost/api/dashboard');
const post = () => new Request('http://localhost/api/auth/sign-out', { method: 'POST' });

test("a request's later checks reuse its passed one for a moment, then ask again", async () => {
  const { check, asked, later } = setup();
  const request = get();

  expect(await check(request)).toBe(true);
  expect(await check(request)).toBe(true);
  expect(asked()).toBe(1);

  later(5000);

  expect(await check(request)).toBe(true);
  expect(asked()).toBe(2);
});

test('every new request asks afresh, so one after a sign-out is refused at once', async () => {
  const { check, asked, signOut } = setup();

  expect(await check(get())).toBe(true);
  signOut();
  expect(await check(get())).toBe(false);
  expect(asked()).toBe(2);
});

test('a request that may write ends the reuse as it starts, and again as it ends', async () => {
  const { rechecks, check, signOut } = setup();
  const streaming = get();

  expect(await check(streaming)).toBe(true);

  const ended = rechecks.admitted(post());

  signOut();
  expect(await check(streaming)).toBe(false);
  ended();
  expect(await check(streaming)).toBe(false);
});

test('a revocation landing while a write is still going is seen once that write ends', async () => {
  const { rechecks, check, signOut } = setup();
  const streaming = get();
  const ended = rechecks.admitted(post());

  expect(await check(streaming)).toBe(true);
  signOut();
  ended();
  expect(await check(streaming)).toBe(false);
});

test('a failed check is never reused, and reading requests leave the reuse alone', async () => {
  const { check, asked, signOut } = setup();
  const request = get();

  signOut();
  expect(await check(request)).toBe(false);
  expect(await check(request)).toBe(false);
  expect(asked()).toBe(2);

  const reading = setup();
  const kept = get();

  await reading.check(kept);
  reading.rechecks.admitted(get())();
  await reading.check(kept);
  expect(reading.asked()).toBe(1);
});
