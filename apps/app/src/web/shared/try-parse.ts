/** What `parse` reads, or undefined where it throws, as date parsers do on a half-typed value. */
export const tryParse = <T>(parse: () => T): T | undefined => {
  try {
    return parse();
  } catch {
    return undefined;
  }
};
