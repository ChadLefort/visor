import { expect, test } from 'bun:test';

import { FileTree } from '@pierre/trees';

import cases from './file-tree.fixtures.json';

// The rows the web's tree shows with every folder open, or for a search, as the iPhone's
// `FileTree` in VisorKit lays them out from the same fixture.
const rowsOf = ({
  paths,
  folders = [],
  query,
}: {
  paths: string[];
  folders?: string[];
  query?: string;
}) => {
  const tree = new FileTree({
    paths: [...paths, ...folders.map((folder) => `${folder}/`)],
    flattenEmptyDirectories: true,
    initialExpansion: 'open',
    fileTreeSearchMode: 'hide-non-matches',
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
