export const bundledInputs = (result: Pick<Bun.BuildOutput, 'metafile'>) => {
  if (!result.metafile) throw new Error('Build failed: Bun returned no metafile to check.');

  return Object.keys(result.metafile.inputs);
};

// Packages whose module state visor's code and an entry's own have to share, so a second copy of one
// breaks the TUI: React's hooks dispatcher, OpenTUI React's app context (the renderer and key
// handler), OpenTUI's renderables, which it recognizes by class, and TanStack Query's client
// context. A second Zustand or reconciler alone shares nothing that breaks, and a second copy of
// what they import is caught here as that package.
const SHARED_ONCE = new Set(['react', '@opentui/core', '@opentui/react', '@tanstack/react-query']);

export const duplicatePackages = (inputs: readonly string[]) => {
  const directories = new Map<string, Set<string>>();

  for (const input of inputs) {
    const match = /^(.*node_modules\/((?:@[^/]+\/)?[^/]+))\//.exec(input);
    const [, directory, name] = match ?? [];

    if (!directory || !name || !SHARED_ONCE.has(name)) continue;

    directories.set(name, (directories.get(name) ?? new Set()).add(directory));
  }

  return [...directories]
    .filter(([, copies]) => copies.size > 1)
    .map(([name, copies]) => ({ name, folders: [...copies].sort() }));
};
