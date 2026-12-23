import { expect, test } from 'bun:test';

import { vmAddress } from '@visor/shared/link/vm-address';

import { withVerdicts } from './instance-verdicts';

const answer = { url: 'https://studio.local', name: 'Studio', online: true, canClone: false };

const verdicts = (given: Partial<Parameters<typeof withVerdicts>[0]>) => {
  const { run, todo } = withVerdicts({ ...answer, repository: 'unknown', ...given });

  return { run, todo };
};

test('an instance with the repository takes a run or a todo', () => {
  const has = { status: 'Has the repository', pickable: true };

  expect(verdicts({ repository: 'has' })).toEqual({ run: has, todo: has });
});

test('one that can clone takes a run, but not a todo, which never clones', () => {
  expect(verdicts({ repository: 'missing', canClone: true })).toEqual({
    run: { status: 'Will clone it', pickable: true },
    todo: { status: "Doesn't have the repository", pickable: false },
  });
});

test('a VM never clones, nor takes a todo', () => {
  const vm = { url: vmAddress({ folder: '/work/shop', machine: '' }), name: 'shop VM' };

  expect(verdicts({ ...vm, repository: 'has' })).toMatchObject({
    run: { pickable: true },
    todo: { pickable: false },
  });

  const { start } = withVerdicts(
    { ...answer, ...vm, repository: 'missing' },
    'github.com/acme/chambers',
  );

  expect(start).toMatchObject({ state: 'blocked', text: expect.not.stringContaining('clone') });
});

test("one that doesn't answer takes nothing, whatever it said before", () => {
  const away = { status: "Doesn't answer", pickable: false };

  expect(verdicts({ online: false, repository: 'has', canClone: true })).toEqual({
    run: away,
    todo: away,
  });
});

test("one that turns the question away may still take the work, so it can't tell", () => {
  const unsure = { status: "Can't tell", pickable: true };

  expect(verdicts({ repository: 'unknown' })).toEqual({ run: unsure, todo: unsure });
});

test('a run waiting to start says why the instance refuses it, or that it clones first', () => {
  const start = (given: Partial<Parameters<typeof withVerdicts>[0]>) =>
    withVerdicts({ ...answer, repository: 'missing', ...given }, 'github.com/acme/chambers').start;

  expect(start({ repository: 'has' })).toBeUndefined();
  expect(start({ repository: 'unknown' })).toBeUndefined();
  expect(start({ online: false })?.state).toBe('blocked');
  expect(start({})?.text).toStartWith(
    "Studio hasn't got github.com/acme/chambers and can't clone it.",
  );
  expect(start({ canClone: true })).toEqual({
    state: 'clones',
    text: 'Studio clones github.com/acme/chambers first, then starts the run.',
  });
});
