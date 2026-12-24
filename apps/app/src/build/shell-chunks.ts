import { join } from 'node:path';

import type { Plugin } from 'vite';

type ModuleImports = {
  importedIds: readonly string[];
  dynamicallyImportedIds: readonly string[];
};

type Graph = { getModuleInfo: (id: string) => ModuleImports | null };

// oxlint-disable-next-line visor/comments -- first-load-budget.ts finds a page by its route's own chunk
// A route stays a chunk of its own, which the first-load budget finds its page by.
const OWN = /\/(?:apps\/app\/src\/(?!routes\/)|packages\/[^/]+\/src\/)/;

const reached = (roots: readonly string[], next: (id: string) => readonly string[]) => {
  const seen = new Set<string>();
  const pending = [...roots];

  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    if (seen.has(id)) continue;

    seen.add(id);
    pending.push(...next(id));
  }

  return seen;
};

const shellChunkNames = (source: string, graph: Graph) => {
  const workspace = join(source, 'routes/_workspace');

  const importsOf = (id: string) => {
    const info = graph.getModuleInfo(id);

    if (!info) throw new Error(`${id} is not in the build; review shell-chunks.ts.`);

    return info;
  };

  const withImports = (roots: readonly string[]) =>
    reached(roots, (id) => graph.getModuleInfo(id)?.importedIds ?? []);

  const componentOf = (route: string) => {
    const file = join(source, 'routes', route);

    return importsOf(file).dynamicallyImportedIds.filter((id) => id.startsWith(`${file}?`));
  };

  const tree = join(source, 'routeTree.gen.ts');
  const routes = importsOf(tree).importedIds;
  const sections = join(source, 'web/settings/SettingsSections.tsx');

  importsOf(sections);

  const entry = withImports([tree]);
  const shell = withImports(componentOf('_workspace.tsx'));
  const settings = withImports(componentOf('settings.tsx'));
  const settingsSections = withImports([sections]);

  const outside = reached(
    routes.filter((id) => !id.startsWith(workspace)),
    (id) => {
      const info = graph.getModuleInfo(id);

      return [...(info?.importedIds ?? []), ...(info?.dynamicallyImportedIds ?? [])].filter(
        (next) => next !== tree && !next.startsWith(workspace),
      );
    },
  );

  const nameOf = (id: string) => {
    if (!outside.has(id)) return 'workspace-shell';

    if (settings.has(id)) return 'shell-and-settings';

    return settingsSections.has(id) ? 'shell-and-settings-sections' : 'shell-and-others';
  };

  return new Map(
    [...shell].flatMap((id) => (OWN.test(id) && !entry.has(id) ? [[id, nameOf(id)] as const] : [])),
  );
};

export const shellChunkGroup = (source: string) => {
  let names: Map<string, string> | undefined;

  return {
    test: OWN,
    debugName: 'shell',
    name: (id: string, graph: Graph) => {
      names ??= shellChunkNames(source, graph);

      return names.get(id);
    },
    includeDependenciesRecursively: false,
  };
};

// oxlint-disable-next-line visor/comments -- how Rolldown splits chunks by itself
/**
 * Every workspace page loads the workspace's shell, but Rolldown gives each set of pages that share
 * a module its own chunk, so the shell came as about a hundred files, most under 2 kB, and two dozen
 * stylesheets. This joins what the shell imports, which adds nothing to a workspace page. What pages
 * outside it can load as well goes apart, by the first of them to need it, so none loads the shell.
 */
export const shellChunks = (): Plugin => ({
  name: 'visor-shell-chunks',
  apply: 'build',
  configEnvironment: (name) =>
    name === 'client'
      ? {
          build: {
            rolldownOptions: {
              output: {
                codeSplitting: { groups: [shellChunkGroup(join(import.meta.dirname, '..'))] },
              },
            },
          },
        }
      : undefined,
});
