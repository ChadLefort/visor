/** `value` in single quotes, which a POSIX shell reads literally; a quote inside closes, escapes and reopens. */
export const singleQuote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

/** `value` as one shell word: as it is when nothing in it needs quoting, otherwise single-quoted. */
export const shellWord = (value: string) =>
  /^[\w@%+=:,./-]+$/.test(value) ? value : singleQuote(value);
