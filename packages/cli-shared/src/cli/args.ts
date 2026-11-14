/**
 * The arguments a command passes on to the tool it runs: everything except the command's own flags and its leading
 * positionals. Anything after `--` passes through untouched.
 */
export const passthroughArgs = (
  rawArgs: string[],
  own: { values?: string[]; booleans?: string[]; positionals?: number },
): string[] => {
  const values = new Set((own.values ?? []).map((name) => `--${name}`));
  const booleans = new Set((own.booleans ?? []).map((name) => `--${name}`));
  const passed: string[] = [];
  let positionals = own.positionals ?? 0;

  for (let index = 0; index < rawArgs.length; index++) {
    const arg = rawArgs[index] ?? '';

    if (arg === '--') {
      passed.push(...rawArgs.slice(index + 1));
      break;
    }

    if (values.has(arg)) index++;
    else if (values.has(arg.split('=')[0] ?? '') || booleans.has(arg)) continue;
    else if (!arg.startsWith('-') && positionals > 0) positionals--;
    else passed.push(arg);
  }

  return passed;
};
