import { expect, it } from 'bun:test';

import { parsePatch } from './parse-patch';
import cases from './patch-lines.fixtures.json';

const linesOf = (patch: string) =>
  parsePatch(patch).flatMap((file) =>
    file.hunks.flatMap((hunk) =>
      hunk.hunkContent.flatMap((part) => {
        const read = (kind: string, lines: readonly string[], start: number, count: number) =>
          lines.slice(start, start + count).map((line) => [kind, line.replace(/\r?\n$/, '')]);

        return part.type === 'context'
          ? read('context', file.additionLines, part.additionLineIndex, part.lines)
          : [
              ...read('removed', file.deletionLines, part.deletionLineIndex, part.deletions),
              ...read('added', file.additionLines, part.additionLineIndex, part.additions),
            ];
      }),
    ),
  );

for (const { name, patch, lines } of cases) {
  it(`reads ${name}`, () => {
    expect(linesOf(patch)).toEqual(lines);
  });
}
