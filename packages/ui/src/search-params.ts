import * as z from 'zod/mini';

/** A search param left out when it doesn't parse, rather than refusing the whole address. */
export const param = <S extends z.core.$ZodType>(schema: S) =>
  z.catch(z.optional(schema), undefined);

// A param that didn't parse is gone, as though the address never had it.
const definedKeys = <T extends object>(search: T): T => {
  const kept = { ...search };

  for (const key in kept) if (kept[key] === undefined) delete kept[key];

  return kept;
};

/** A route's search params, each one checked on its own. */
export const searchSchema = <S extends z.core.$ZodLooseShape>(shape: S) =>
  z.pipe(z.object(shape), z.transform(definedKeys));

/** Several choices as the address holds them: one stays plain, so its link reads as it always did. */
export const listValue = (items: readonly string[]) =>
  items.length > 1 ? [...items] : items.at(0);

export const listOf = (value: string | readonly string[] | undefined) => [value ?? []].flat();

/** Choices from a list param, kept up to `max`; ones that don't parse drop on their own. */
export const listParam = (item: z.core.$ZodType<string, string>, max = 50) =>
  param(
    z.pipe(
      z.union([z.string(), z.array(z.unknown())]),
      z.transform((value) =>
        listValue(
          [...new Set([value].flat())].filter((choice) => z.validate(item, choice)).slice(0, max),
        ),
      ),
    ),
  );
