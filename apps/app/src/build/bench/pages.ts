import { measured } from './metrics';

export const PAGES = {
  '/chat': { url: '/chat', routes: ['_workspace.tsx', '_workspace.chat.index.tsx'] },
  '/work/$key': {
    url: '/work/TEST-436',
    routes: ['_workspace.tsx', '_workspace.work.$key.tsx'],
  },
  '/calendar': { url: '/calendar', routes: ['_workspace.tsx', '_workspace.calendar.tsx'] },
  // Desktop visits the index before redirecting to the first section.
  '/settings': {
    url: '/settings',
    routes: ['settings.tsx', 'settings.index.tsx', 'settings.$section.tsx'],
  },
  '/code': { url: '/code', routes: ['_workspace.tsx', '_workspace.code.tsx'] },
};

/** Pages only cold loads measure, beside `PAGES`, so each screen the Mac bench visits has its web page to compare. */
export const LOADED_PAGES = {
  '/': '/',
  '/todos': '/todos',
  '/jira': '/jira',
  '/github': '/github',
};

type ChunkNode = { src?: string | null; isEntry?: boolean; imports?: string[] };

type Chunk = ChunkNode & { file: string; css?: string[] };

export type Sizes = Map<string, number>;

const isRoute = (src: string | null | undefined, routes: string[]) => {
  const path = src?.split('?')[0];

  return routes.some(
    (file) => path === `src/routes/${file}` || path?.endsWith(`/src/routes/${file}`),
  );
};

// oxlint-disable-next-line visor/comments -- Vite manifest and plugin bundle name sources differently
/**
 * The chunks a page with these route files loads first: the entries and route chunks with
 * everything they import statically. Vite's manifest names sources from the app's root, while the
 * bundle the build hands its plugins names them by absolute path.
 */
export const firstLoadChunks = <T extends ChunkNode>(
  graph: Record<string, T>,
  routes: string[],
) => {
  const seen = new Set<string>();

  const pending = Object.keys(graph).filter(
    (key) => graph[key].isEntry || isRoute(graph[key].src, routes),
  );

  for (let key = pending.pop(); key !== undefined; key = pending.pop()) {
    if (seen.has(key)) continue;

    seen.add(key);
    pending.push(...(graph[key].imports ?? []).filter((file) => Object.hasOwn(graph, file)));
  }

  return [...seen].map((key) => graph[key]);
};

export const totalOf = (files: Iterable<string>, sizes: Sizes, extension: string) =>
  [...files]
    .filter((file) => file.endsWith(extension))
    .reduce((sum, file) => sum + (sizes.get(file) ?? 0), 0);

export const pageBytes = (manifest: Record<string, Chunk>, sizes: Sizes) =>
  Object.entries(PAGES).flatMap(([page, { routes }]) => {
    const files = new Set(
      firstLoadChunks(manifest, routes).flatMap(({ file, css }) => [file, ...(css ?? [])]),
    );

    return [
      measured('bundle', `bundle: ${page} js`, totalOf(files, sizes, '.js')),
      measured('bundle', `bundle: ${page} css`, totalOf(files, sizes, '.css')),
      measured('bundle files', `bundle: ${page} files`, files.size),
    ];
  });
