import { type CodeLineMatch, wholeWordPattern } from '@visor/shared/code/code';

import type { Row } from './FinderResults';

export type ReplaceSpec = {
  mode: 'plain' | 'regex';
  query: string;
  replacement: string;
  matchCase?: boolean;
  wholeWord?: boolean;
};

export type MatchRow = Row & {
  kind: 'match';
  line: number;
  text: string;
  start: number;
  end: number;
  /** What it becomes. Without it, there's only why it can't be replaced. */
  next?: string;
  problem?: string;
};

export type FileRow = Row & {
  kind: 'file';
  /** The ids of its matches that can be replaced. */
  matches: string[];
};

export type ReplaceRow = FileRow | MatchRow;

/** One file's matches that are going ahead. */
export type FilePick = { path: string; matches: (MatchRow & { next: string })[] };

const LINE_TOO_LONG = 'This line is too long to replace here';
const NO_CAPTURES = 'Visor can’t fill in the groups on this line';

// FFF's regex is Rust's, so these two spellings have to become JavaScript's. A pattern JavaScript
// reads differently fails the check on what it matched, rather than filling in the wrong text.
const compile = ({ query, matchCase, wholeWord }: ReplaceSpec) => {
  const inline = query.startsWith('(?i)');
  const source = inline ? query.slice(4) : query;

  const pattern = (wholeWord ? wholeWordPattern(source, 'regex') : source).replaceAll(
    '(?P<',
    '(?<',
  );

  const insensitive = inline || (!matchCase && query === query.toLowerCase());

  for (const flags of ['yu', 'y']) {
    try {
      return new RegExp(pattern, insensitive ? `${flags}i` : flags);
    } catch {
      // Unicode mode refuses some escapes Rust allows, so it tries again without.
    }
  }
};

const fillFrom = (spec: ReplaceSpec) => {
  if (spec.mode === 'plain' || !spec.replacement.includes('$')) return () => spec.replacement;

  const regex = compile(spec);

  return (text: string, start: number, end: number) => {
    if (!regex) return undefined;

    regex.lastIndex = start;

    if (regex.exec(text)?.[0].length !== end - start) return undefined;

    regex.lastIndex = start;

    const replaced = text.replace(regex, spec.replacement);

    return replaced.slice(start, replaced.length - (text.length - end));
  };
};

// FFF keeps a byte order mark as part of the first line, which reading a file drops.
const withoutMark = (match: CodeLineMatch): CodeLineMatch =>
  match.text.startsWith('﻿')
    ? {
        ...match,
        text: match.text.slice(1),
        ranges: match.ranges.map(([start, end]) => [Math.max(start - 1, 0), end - 1]),
      }
    : match;

const matchRows = (raw: CodeLineMatch, fill: ReturnType<typeof fillFrom>): MatchRow[] => {
  const { path, line, text, ranges } = withoutMark(raw);
  const base = { kind: 'match' as const, path, line, text };

  // FFF cuts a long line short, and with no ranges left it doesn't say where in it the match is.
  if (!ranges.length)
    return [{ ...base, id: `${path}:${line}`, start: 0, end: 0, problem: LINE_TOO_LONG }];

  return ranges.map(([start, end]) => {
    const next = fill(text, start, end);

    return {
      ...base,
      id: `${path}:${line}:${start}`,
      start,
      end,
      ...(next === undefined ? { problem: NO_CAPTURES } : { next }),
    };
  });
};

/** Each match with what it becomes, under its file. Grep keeps a file's lines together. */
export const replaceRows = (lines: readonly CodeLineMatch[], spec: ReplaceSpec) => {
  const fill = fillFrom(spec);
  const rows: ReplaceRow[] = [];
  let file: FileRow | undefined;

  for (const match of lines) {
    if (file?.path !== match.path) {
      file = { kind: 'file', id: `file:${match.path}`, path: match.path, matches: [] };
      rows.push(file);
    }

    for (const row of matchRows(match, fill)) {
      if (row.next !== undefined) file.matches.push(row.id);

      rows.push(row);
    }
  }

  return rows;
};

const isReplaceable = (row: ReplaceRow): row is FilePick['matches'][number] =>
  row.kind === 'match' && row.next !== undefined;

/** What's been chosen: whatever hasn't been left out. */
export const pickedFiles = (rows: readonly ReplaceRow[], excluded: ReadonlySet<string>) => {
  const files = new Map<string, FilePick>();

  for (const row of rows) {
    if (!isReplaceable(row) || excluded.has(row.id)) continue;

    const pick = files.get(row.path) ?? { path: row.path, matches: [] };

    pick.matches.push(row);
    files.set(row.path, pick);
  }

  return [...files.values()];
};

export const countMatches = (files: readonly FilePick[]) =>
  files.reduce((total, { matches }) => total + matches.length, 0);

/** A row's matches all go or all stay, so a file with some left out brings them back first. */
export const toggledExclusions = (excluded: ReadonlySet<string>, row: ReplaceRow) => {
  if (row.kind === 'match' && row.next === undefined) return excluded;

  const ids = row.kind === 'file' ? row.matches : [row.id];
  const next = new Set(excluded);
  const leaveOut = ids.some((id) => !excluded.has(id));

  for (const id of ids) {
    if (leaveOut) next.add(id);
    else next.delete(id);
  }

  return next;
};
