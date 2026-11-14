// Whether a long option is spelled by this argument. Tools accept any unique prefix, so `--in`
// is `--in-place` to sed and `--out` is `--output` to sort.
export const spells = (arg: string, option: string) => {
  const name = arg.split('=')[0] ?? '';

  return (
    name === option ||
    (option.startsWith('--') && name.startsWith('--') && name.length > 2 && option.startsWith(name))
  );
};

// Whether any argument is one of these options, alone, as `--option=value` or as a prefix.
export const has = (args: string[], ...options: string[]) =>
  args.some((arg) => options.some((option) => spells(arg, option)));

// Whether a short option is set, alone or bundled like `-uf`.
export const hasShort = (args: string[], letter: string) =>
  args.some((arg) => /^-[a-zA-Z]+$/.test(arg) && arg.includes(letter));

// Whether a short option is set, alone, bundled like `-uo` or with its value attached like
// `-oout.txt`. What follows a letter in `values`, which takes a value, is that value.
export const setsShort = (args: string[], letter: string, values: string) =>
  args.some((arg) => {
    if (!/^-[^-]/.test(arg)) return false;

    for (const char of arg.slice(1)) {
      if (char === letter) return true;

      if (values.includes(char)) return false;
    }

    return false;
  });

// The values of an option given as `-x v`, `-xv`, `--long v` or `--long=v`.
export const optionValues = (args: string[], short: string, long: string) =>
  args.flatMap((arg, at) => {
    if (arg === short || arg === long) return [args[at + 1] ?? ''];

    if (arg.startsWith(`${long}=`)) return [arg.slice(long.length + 1)];

    return arg.startsWith(short) && !arg.startsWith('--') ? [arg.slice(short.length)] : [];
  });

// A tool's own words, past its options and their values, like gh's `-R owner/repo`, and `--`.
export const plainWords = (args: string[], values: ReadonlySet<string> = new Set()) =>
  args.filter(
    (arg, index) => arg !== '--' && !arg.startsWith('-') && !values.has(args[index - 1] ?? ''),
  );

// The last time an option is given, which is the one gh's parser keeps.
export const optionValue = (args: string[], ...names: string[]) => {
  const wanted = new Set(names);
  const at = args.findLastIndex((arg) => wanted.has(arg.split('=')[0] ?? ''));
  const arg = args[at];

  if (at === -1 || !arg) return undefined;

  return arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : args[at + 1];
};
