import * as z from 'zod/mini';

export const JsonObjectSchema = z.record(z.string(), z.unknown());

export const withError = <S extends z.core.$ZodType>(schema: S, error: string) =>
  z.pipe(z.unknown().check(z.refine((value) => z.validate(schema, value), { error })), schema);

export const isDateString = (value: string) => Number.isFinite(Date.parse(value));

export const isIsoInstant = (value: string) =>
  isDateString(value) && new Date(value).toISOString() === value;

/**
 * `value` as an http or https URL without a user or password in it, or undefined: never a `file:`
 * or `javascript:` link, and never credentials that would ride along in a log or a link.
 */
export const webUrl = (value: string) => {
  const url = URL.canParse(value) ? new URL(value) : undefined;

  return url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
    ? url
    : undefined;
};

export const isWebOrigin = (value: string) => webUrl(value)?.origin === value;

export const WebUrlSchema = z.string().check(z.refine((value) => webUrl(value) !== undefined));
