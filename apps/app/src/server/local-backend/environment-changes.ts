import type { EnvironmentChanges } from '@visor/shared/background';

type Environment = NodeJS.ProcessEnv;

/**
 * The parts of the login shell's variables that differ from one run of it to the next, like a
 * prompt's session key or a version manager's per-shell folder on PATH: by name, the positions in
 * its colon-separated value that move, or null when the whole variable comes and goes.
 */
export type VolatileParts = ReadonlyMap<string, readonly number[] | null>;

const entries = (value: string) => value.split(':');

const names = (...environments: Environment[]) =>
  [...new Set(environments.flatMap((environment) => Object.keys(environment)))].toSorted();

/** What differs between two runs of the same login shell, read one right after the other. */
export const volatileParts = (first: Environment, second: Environment): VolatileParts => {
  const parts = new Map<string, number[] | null>();

  for (const name of names(first, second)) {
    const a = first[name];
    const b = second[name];

    if (a === b) continue;

    if (a === undefined || b === undefined) {
      parts.set(name, null);
      continue;
    }

    const [left, right] = [entries(a), entries(b)];

    parts.set(
      name,
      left.length === right.length
        ? left.flatMap((entry, index) => (entry === right[index] ? [] : [index]))
        : null,
    );
  }

  return parts;
};

// Equal once the positions that move between runs are set aside.
const sameValue = (before: string, after: string, moving: readonly number[] | undefined) => {
  if (before === after) return true;

  if (!moving) return false;

  const [left, right] = [entries(before), entries(after)];

  return (
    left.length === right.length &&
    left.every((entry, index) => entry === right[index] || moving.includes(index))
  );
};

// A few names each, of a length a report carries; a longer name isn't listed.
const LISTED = 24;
const LISTABLE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

/**
 * The variables added, removed or changed between the environment a backend started with and a
 * fresh read of the login shell, by name only, leaving out what the shell changes on every run.
 */
export const environmentChanges = (
  before: Environment,
  after: Environment,
  moving: VolatileParts = new Map(),
): EnvironmentChanges => {
  const changes: EnvironmentChanges = { added: [], removed: [], changed: [] };

  for (const name of names(before, after).filter((name) => LISTABLE.test(name))) {
    const [old, current, parts] = [before[name], after[name], moving.get(name)];

    if (parts === null || old === current) continue;

    if (old === undefined) changes.added.push(name);
    else if (current === undefined) changes.removed.push(name);
    else if (!sameValue(old, current, parts)) changes.changed.push(name);
  }

  return {
    added: changes.added.slice(0, LISTED),
    removed: changes.removed.slice(0, LISTED),
    changed: changes.changed.slice(0, LISTED),
  };
};

export const hasChanges = ({ added, removed, changed }: EnvironmentChanges) =>
  added.length + removed.length + changed.length > 0;
