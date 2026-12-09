import type { ChangeSet, Text } from '@codemirror/state';

export type SyntaxEdit = {
  range: {
    start: { line: number; character: number };
    end: { line: number; character: number };
  };
  newText: string;
};

export const changesToSyntaxEdits = (startDoc: Text, changes: ChangeSet): SyntaxEdit[] => {
  const edits: SyntaxEdit[] = [];

  changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    const start = startDoc.lineAt(fromA);
    const end = startDoc.lineAt(toA);

    edits.push({
      range: {
        start: { line: start.number - 1, character: fromA - start.from },
        end: { line: end.number - 1, character: toA - end.from },
      },
      newText: inserted.toString(),
    });
  });

  return edits;
};
