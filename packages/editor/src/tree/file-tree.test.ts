import { expect, test } from 'bun:test';

import { FileTree } from '@pierre/trees';

import cases from './file-tree.fixtures.json';
import { TREE_ROWS } from './rows';

// oxlint-disable-next-line visor/comments
// The rows the web's tree shows with every directory open, or for a search, as the iPhone's
// `FileTree` in VisorKit lays them out from the same fixture.
const rowsOf = ({
  paths,
  folders: directories = [],
  query,
}: {
  paths: string[];
  folders?: string[];
  query?: string;
}) => {
  const tree = new FileTree({
    paths: [...paths, ...directories.map((directory) => `${directory}/`)],
    ...TREE_ROWS,
    initialExpansion: 'open',
  });

  if (query) tree.openSearch(query);

  return tree.getVisibleRows(0, tree.getVisibleCount()).map((row) => ({
    path: row.path.replace(/\/$/, ''),
    name: row.flattenedSegments?.map((segment) => segment.name).join('/') ?? row.name,
    depth: row.depth,
    folder: row.kind === 'directory',
  }));
};

test.each(cases.map((item) => [item.name, item] as const))('%s', (_, item) => {
  expect(rowsOf(item)).toEqual(item.rows);
});
