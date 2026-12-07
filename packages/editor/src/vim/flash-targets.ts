import type { Text } from '@codemirror/state';
import escapeStringRegexp from 'escape-string-regexp';

const LOWERCASE = 'asdfghjklqwertyuiopzxcvbnm';

const LABELS = Array.from(`${LOWERCASE}${LOWERCASE.toUpperCase()}`);

type Span = { from: number; to: number };

export type FlashTarget = Span & { label?: string };

const findMatches = (doc: Text, visible: readonly Span[], pattern: string, ignoreCase: boolean) => {
  const search = new RegExp(escapeStringRegexp(pattern), ignoreCase ? 'gi' : 'g');

  return visible.flatMap(({ from, to }) => {
    const text = doc.sliceString(from, to);
    const found: Span[] = [];

    for (let match = search.exec(text); match; match = search.exec(text)) {
      found.push({ from: from + match.index, to: from + match.index + match[0].length });
      search.lastIndex = match.index + 1;
    }

    search.lastIndex = 0;

    return found;
  });
};

const placeOf = (doc: Text, at: number) => {
  const line = doc.lineAt(at);

  return { line: line.number, column: at - line.from };
};

export const flashTargets = (
  doc: Text,
  visible: readonly Span[],
  pattern: string,
  cursor: number,
): FlashTarget[] => {
  if (!pattern) return [];

  const ignoreCase = pattern === pattern.toLowerCase();
  const fold = (character: string) => (ignoreCase ? character.toLowerCase() : character);
  const matches = findMatches(doc, visible, pattern, ignoreCase);
  const following = new Set(matches.map(({ to }) => fold(doc.sliceString(to, to + 1))));
  const labels = LABELS.filter((label) => !following.has(fold(label)));
  const here = placeOf(doc, cursor);

  const distance = (at: number) => {
    const { line, column } = placeOf(doc, at);

    return [Math.abs(line - here.line), Math.abs(column - here.column)] as const;
  };

  return matches
    .map((match) => ({ match, away: distance(match.from) }))
    .toSorted((a, b) => a.away[0] - b.away[0] || a.away[1] - b.away[1])
    .map(({ match }, index) => ({ ...match, label: labels[index] }));
};
