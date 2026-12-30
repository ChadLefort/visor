// oxlint-disable-next-line visor/comments -- structuredClone refuses the document objects in a value read in a Pi Durable commit
export function plainCopy<T>(value: T): T;

export function plainCopy(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value;

  if (Array.isArray(value)) return value.map((item: unknown) => plainCopy(item));

  const copy: Record<string, unknown> = {};

  for (const [key, held] of Object.entries(value)) {
    if (held !== undefined) copy[key] = plainCopy(held);
  }

  return copy;
}
