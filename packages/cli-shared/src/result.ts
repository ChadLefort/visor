export type Result<T = void> = { ok: true; data: T } | { ok: false; error: string };

export const resultData = <T>(result: Result<T>) => {
  if (!result.ok) throw new Error(result.error);

  return result.data;
};
