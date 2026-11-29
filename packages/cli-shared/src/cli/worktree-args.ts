type WorktreeArgs = { scope: 'local' | 'origin'; ref: string; name: string };

/** `<ref>`, `<ref> <name>`, `local|origin <ref>` or `local|origin <ref> <name>`. */
export const parseWorktreeArgs = (positionals: string[]): WorktreeArgs | string => {
  const isScope = (value: string | undefined): value is WorktreeArgs['scope'] =>
    value === 'local' || value === 'origin';

  const [first = '', second, third] = positionals;

  if (positionals.length > 3) return 'Expected [local|origin] <ref> [name].';

  if (positionals.length === 3 && !isScope(first)) {
    return 'With three arguments the first must be local or origin.';
  }

  if (isScope(first)) {
    return second
      ? { scope: first, ref: second, name: third ?? second }
      : 'Name a ref after the scope.';
  }

  return { scope: 'local', ref: first, name: second ?? first };
};
