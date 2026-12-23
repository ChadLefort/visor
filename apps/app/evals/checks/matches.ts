import { JsonObjectSchema } from '@visor/shared/wire';

export type Pattern =
  | string
  | number
  | boolean
  | RegExp
  | ((value: unknown) => boolean)
  | readonly Pattern[]
  | { readonly [field: string]: Pattern };

const isList = (pattern: Pattern): pattern is readonly Pattern[] => Array.isArray(pattern);

const fieldsMatch = (value: unknown, fields: { readonly [field: string]: Pattern }) => {
  const found = JsonObjectSchema.safeParse(value).data;

  return Boolean(
    found && Object.entries(fields).every(([field, wanted]) => matches(found[field], wanted)),
  );
};

export const matches = (value: unknown, pattern: Pattern): boolean => {
  if (typeof pattern === 'function') return pattern(value);

  if (pattern instanceof RegExp) return typeof value === 'string' && pattern.test(value);

  if (isList(pattern)) {
    return (
      Array.isArray(value) &&
      value.length === pattern.length &&
      pattern.every((wanted, index) => matches(value[index], wanted))
    );
  }

  return typeof pattern === 'object' ? fieldsMatch(value, pattern) : value === pattern;
};

export const present: (value: unknown) => boolean = Boolean;

export const absent = (value: unknown) => value === undefined;

export const holds =
  (...wanted: Pattern[]) =>
  (value: unknown) =>
    wanted.every((item) => [value].flat().some((each) => matches(each, item)));

export const listOf =
  (length: number, item: Pattern = present) =>
  (value: unknown) =>
    Array.isArray(value) && value.length === length && value.every((each) => matches(each, item));

export const either =
  (...patterns: Pattern[]) =>
  (value: unknown) =>
    patterns.some((pattern) => matches(value, pattern));
