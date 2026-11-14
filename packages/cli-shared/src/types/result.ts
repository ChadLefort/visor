export type Result<T = void> = { ok: true; data: T } | { ok: false; error: string };

/** A result's data, or its error thrown, as a query function wants it. */
export const resultData = <T>(result: Result<T>) => {
  if (!result.ok) throw new Error(result.error);

  return result.data;
};
