import * as z from 'zod/mini';

export const JsonObjectSchema = z.record(z.string(), z.unknown());

export const ObjectOrEmptySchema = z.catch(JsonObjectSchema, {});

export const LooseTextSchema = z.catch(z.string(), '');

export const LooseCountSchema = z.catch(z.number(), 0);

export const LooseFlagSchema = z.catch(z.boolean(), false);

export const lenient = <Shape extends z.core.$ZodShape>(shape: Shape) => {
  const schema = z.object(shape);

  return z.catch(schema, () => schema.parse({}));
};

export const looseList = <Item extends z.core.$ZodType>(item: Item) => z.catch(z.array(item), []);

// oxlint-disable-next-line visor/comments
/** Text longer than this is shown as it is rather than parsed as JSON, which would hold up the page. */
export const MAX_PARSE_LENGTH = 2_000_000;

export const parseOrThrow = <S extends z.core.$ZodType>(
  schema: S,
  value: unknown,
  fail: (error: z.core.$ZodError) => Error,
): z.output<S> => {
  const parsed = z.safeParse(schema, value);

  if (!parsed.success) throw fail(parsed.error);

  return parsed.data;
};

export const issuePaths = (error: z.core.$ZodError) =>
  error.issues
    .map(({ path, code }) => `${path.map(String).join('.') || 'the value'} (${code})`)
    .join(', ');

export type InvalidItem = { index: number; problem: string };

const problemOf = (error: z.core.$ZodError) =>
  error.issues
    .map((issue) =>
      issue.path.length ? `${issue.path.map(String).join('.')}: ${issue.message}` : issue.message,
    )
    .join('; ');

export const keepValid = <S extends z.core.$ZodType>(
  items: readonly unknown[],
  schema: S,
  onInvalid: (invalid: InvalidItem) => void,
): z.output<S>[] =>
  items.flatMap((item, index) => {
    const parsed = z.safeParse(schema, item);

    if (parsed.success) return [parsed.data];

    onInvalid({ index, problem: problemOf(parsed.error) });

    return [];
  });

const REMEMBERED_REPORTS = 500;

export const reportOnce = () => {
  const reported = new Set<string>();

  return (identity: readonly unknown[], report: () => void) => {
    const key = JSON.stringify(identity);

    if (reported.has(key)) return;

    reported.add(key);

    if (reported.size > REMEMBERED_REPORTS) {
      const [oldest] = reported;

      reported.delete(oldest);
    }

    report();
  };
};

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

export const WebUrlSchema = z
  .string()
  .check(z.refine((value) => !/[\s\p{Cc}]/u.test(value) && webUrl(value) !== undefined));

export const AmountSchema = z.number().check(z.gte(0));
