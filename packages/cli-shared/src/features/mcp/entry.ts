export const without = <T>(settings: Record<string, T>, names: readonly string[]) =>
  Object.fromEntries(Object.entries(settings).filter(([name]) => !names.includes(name)));

export const withAuthorization = <T>(
  headers: Record<string, T> | undefined,
  authorization: string,
): Record<string, T | string> => ({
  ...Object.fromEntries(
    Object.entries(headers ?? {}).filter(([name]) => name.toLowerCase() !== 'authorization'),
  ),
  Authorization: authorization,
});
