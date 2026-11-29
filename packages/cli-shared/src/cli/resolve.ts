import type { Resolvable } from 'citty';

export const resolveValue = async <T extends object>(value: Resolvable<T>): Promise<T> =>
  typeof value === 'function' ? value() : value;
