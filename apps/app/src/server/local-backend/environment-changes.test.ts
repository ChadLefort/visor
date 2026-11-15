import { expect, test } from 'bun:test';

import { environmentChanges, hasChanges, volatileParts } from './environment-changes';

test('names what was added, changed and removed, never a value', () => {
  const changes = environmentChanges(
    { HOME: '/h', PATH: '/usr/bin', OLD_TOKEN: 'secret-1', API_TOKEN: 'secret-2' },
    { HOME: '/h', PATH: '/opt/bin:/usr/bin', NEW_TOKEN: 'secret-3', API_TOKEN: 'secret-4' },
  );

  expect(changes).toEqual({
    added: ['NEW_TOKEN'],
    removed: ['OLD_TOKEN'],
    changed: ['API_TOKEN', 'PATH'],
  });
  expect(JSON.stringify(changes)).not.toContain('secret');
  expect(hasChanges(changes)).toBe(true);
  expect(hasChanges(environmentChanges({ A: '1' }, { A: '1' }))).toBe(false);
});

// Starship's session key and fnm's per-shell folder on PATH are new in every login shell.
test('leaves out what the login shell changes on every run, but not a real change beside it', () => {
  const first = {
    STARSHIP_SESSION_KEY: 'a1',
    PATH: '/h/.local/state/fnm_multishells/1_1/bin:/opt/bin:/usr/bin',
    SHELL_ONLY_SOMETIMES: 'x',
  };

  const second = {
    STARSHIP_SESSION_KEY: 'b2',
    PATH: '/h/.local/state/fnm_multishells/2_2/bin:/opt/bin:/usr/bin',
  };

  const moving = volatileParts(first, second);

  expect([...moving]).toEqual([
    ['PATH', [0]],
    ['SHELL_ONLY_SOMETIMES', null],
    ['STARSHIP_SESSION_KEY', [0]],
  ]);

  const copy = {
    STARSHIP_SESSION_KEY: 'z9',
    PATH: '/h/.local/state/fnm_multishells/0_0/bin:/opt/bin:/usr/bin',
  };

  expect(hasChanges(environmentChanges(copy, first, moving))).toBe(false);

  // A folder added to PATH moves every entry after it, so PATH counts as changed.
  expect(
    environmentChanges(
      copy,
      { ...first, PATH: '/h/.local/state/fnm_multishells/3_3/bin:/new/bin:/opt/bin:/usr/bin' },
      moving,
    ).changed,
  ).toEqual(['PATH']);
  expect(
    environmentChanges(
      copy,
      { ...first, PATH: '/h/.local/state/fnm_multishells/3_3/bin:/other/bin:/usr/bin' },
      moving,
    ).changed,
  ).toEqual(['PATH']);
});

test('lists a bounded few names, each short enough to report', () => {
  const after = Object.fromEntries(
    Array.from({ length: 40 }, (_, index) => [`TOKEN_${String(index).padStart(2, '0')}`, 'x']),
  );

  expect(environmentChanges({}, after).added).toHaveLength(24);
  expect(environmentChanges({}, { [`A${'B'.repeat(64)}`]: 'x' }).added).toEqual([]);
});
