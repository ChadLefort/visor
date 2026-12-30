// oxlint-disable-next-line visor/comments -- Pi Durable's document objects can't be cloned
/** Copies a value read in a commit, whose document objects structuredClone refuses. */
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
