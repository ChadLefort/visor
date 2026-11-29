import * as z from 'zod/mini';

export const param = <S extends z.core.$ZodType>(schema: S) =>
  z.catch(z.optional(schema), undefined);

const definedKeys = <T extends object>(search: T): T => {
  const kept = { ...search };

  for (const key in kept) if (kept[key] === undefined) delete kept[key];

  return kept;
};

export const searchSchema = <S extends z.core.$ZodLooseShape>(shape: S) =>
  z.pipe(z.object(shape), z.transform(definedKeys));

// Keep single-item values scalar for backwards-compatible URLs.
export const listValue = (items: readonly string[]) =>
  items.length > 1 ? [...items] : items.at(0);

export const listOf = (value: string | readonly string[] | undefined) => [value ?? []].flat();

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
