export const singleQuote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

export const shellWord = (value: string) =>
  /^[\w@%+=:,./-]+$/.test(value) ? value : singleQuote(value);
