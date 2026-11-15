// What each shipped package's own files say about its licence: package.json's `license`, the
// licence and NOTICE files beside it, and the copyright lines in them.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Shipped } from './packages';

/** Licences that ask for no more than their text and notices to travel with copies. */
const PERMISSIVE = new Set([
  '0BSD',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'CC0-1.0',
  'ISC',
  'MIT',
  'MIT-0',
  'Unlicense',
  'Zlib',
]);

/** Licences whose terms reach past attribution: share-alike, source offers or relinking. */
const COPYLEFT = /(?:^|[^A-Z])(?:A?GPL|LGPL|MPL|EPL|CDDL|EUPL|OSL|CC-BY-SA)/i;

const LICENSE_FILE = /^(?:licen[cs]e|copying|unlicense)(?:[-._].*)?$/i;
const NOTICE_FILE = /^notice(?:[-._].*)?$/i;

export type Flag = {
  kind: 'copyleft' | 'no-licence' | 'no-text' | 'unusual' | 'dual';
  why: string;
};

export type Text = { file: string; text: string };

export type Licensed = {
  name: string;
  version: string;
  /** The SPDX expression as the package states it, or `UNKNOWN`. */
  license: string;
  /** What Visor takes it under: the expression, or the permissive side of a choice. */
  chosen: string;
  copyright: string[];
  texts: Text[];
  notices: Text[];
  flags: Flag[];
};

const stated = (data: Record<string, unknown>) => {
  const { license, licenses } = data;

  if (typeof license === 'string') return license;

  if (license && typeof license === 'object' && 'type' in license) return String(license.type);

  if (Array.isArray(licenses))
    return licenses
      .map((item: unknown) =>
        item && typeof item === 'object' && 'type' in item ? String(item.type) : String(item),
      )
      .join(' OR ');

  return 'UNKNOWN';
};

const CANONICAL = new Map(
  [...PERMISSIVE, 'MPL-2.0', 'LGPL-2.1-or-later', 'LGPL-2.0-only', 'LGPL-2.1-only', 'OFL-1.1'].map(
    (id) => [id.toLowerCase(), id],
  ),
);

/** The expression in SPDX's spelling: `apache-2.0` and `MPL 2.0` as `Apache-2.0` and `MPL-2.0`. */
const normalize = (expression: string) =>
  expression
    .replace(/\b(Apache|MPL)\s+(\d)/gi, '$1-$2')
    .replace(/[\w.+-]+/g, (term) => CANONICAL.get(term.toLowerCase()) ?? term);

const terms = (expression: string) =>
  expression
    .replace(/[()]/g, ' ')
    .split(/\s+(?:OR|AND|WITH)\s+|\s+/)
    .filter(Boolean);

/** The side of an OR that Visor takes: its first permissive option. */
const choose = (expression: string) => {
  const bare = expression.replace(/^\((.*)\)$/, '$1');

  if (!/\sOR\s/.test(bare) || /\sAND\s/.test(bare)) return expression;

  return bare.split(/\s+OR\s+/).find((option) => PERMISSIVE.has(option)) ?? expression;
};

const authorName = (author: unknown) => {
  if (typeof author === 'string') return author.replace(/\s*[<(].*$/, '');

  if (author && typeof author === 'object' && 'name' in author) return String(author.name);

  return undefined;
};

// A holder's line, like `Copyright (c) 2024 Someone`, rather than the licence's own words.
const COPYRIGHT_LINE =
  /^(?:[Cc]opyright|COPYRIGHT)\s+(?:\([cC]\)|©|\d|[A-Z])|^©\s*\d|^\([cC]\)\s*\d/;

// The GPL family's own copyright and the blanks licence templates leave for a holder.
const TEMPLATE =
  /COPYRIGHT AND PERMISSION|<(?:year|name|owner|copyright)[^>]*>|\[yyyy\]|\{yyyy\}|\[name of|Free Software Foundation/i;

/** The copyright lines in licence texts, in order, each once. */
export const copyrightLines = (texts: Text[]) => [
  ...new Set(
    texts.flatMap(({ text }) =>
      text
        .split('\n')
        .map((line) => line.replace(/^\s*(?:\/\/|#|\*)?\s*/, '').trim())
        .filter((line) => COPYRIGHT_LINE.test(line) && !TEMPLATE.test(line)),
    ),
  ),
];

/** The copyright lines in the licence texts, or the package's author when they hold none. */
const copyrightOf = (texts: Text[], data: Record<string, unknown>) => {
  const lines = copyrightLines(texts).slice(0, 6);
  const author = authorName(data.author);

  return lines.length ? lines : author ? [`Copyright (c) ${author}`] : [];
};

/** What a copyleft licence asks of a download beyond carrying its text. */
const copyleftTerms = (expression: string) => {
  if (/LGPL/.test(expression))
    return `${expression}: the LGPL part must stay replaceable by the user, and its source (or a written offer of it) must come with the download`;

  if (/MPL/.test(expression))
    return `${expression}: file-level copyleft. Visor ships the files unchanged; where they're bundled or minified, the download must say where their source is, which this file does by naming the npm release, and a changed file would have to stay MPL`;

  return `${expression} is copyleft: shipping it may put Visor's own code under its terms`;
};

const flagsOf = (license: string, chosen: string, texts: Text[]): Flag[] => {
  const flags: Flag[] = [];

  if (license === 'UNKNOWN')
    flags.push({ kind: 'no-licence', why: 'package.json names no licence' });
  else if (COPYLEFT.test(chosen)) flags.push({ kind: 'copyleft', why: copyleftTerms(chosen) });
  else if (terms(chosen).some((term) => !PERMISSIVE.has(term) && term !== 'LLVM-exception'))
    flags.push({ kind: 'unusual', why: `${chosen} isn't one of the common permissive licences` });

  if (chosen !== license)
    flags.push({ kind: 'dual', why: `offered as ${license}; Visor takes ${chosen}` });

  if (!texts.length && license !== 'UNKNOWN')
    flags.push({ kind: 'no-text', why: 'the package ships no licence text' });

  return flags;
};

const filesIn = (folder: string, pattern: RegExp, prefix = '') =>
  readdirSync(folder, { withFileTypes: true })
    .filter((item) => item.isFile() && pattern.test(item.name))
    .map((item) => item.name)
    .sort()
    .map((file) => ({
      file: `${prefix}${file}`,
      // Git checks out text with LF endings, so a CRLF licence would make the file differ.
      text: readFileSync(join(folder, file), 'utf8').replace(/\r\n?/g, '\n').trim(),
    }));

/** A package's own licence files, then those of the projects it vendors under `vendor/`. */
const filesMatching = (folder: string, pattern: RegExp) => {
  const vendor = join(folder, 'vendor');

  const vendored = existsSync(vendor)
    ? readdirSync(vendor, { withFileTypes: true })
        .filter((item) => item.isDirectory())
        .map((item) => item.name)
        .sort()
        .flatMap((name) => filesIn(join(vendor, name), pattern, `vendor/${name}/`))
    : [];

  return [...filesIn(folder, pattern), ...vendored];
};

/**
 * Reads a shipped package's licence from its folder under `root`. `fallback` gives the text for a
 * package that ships none, when the repository keeps a copy from its source.
 */
export const readLicense = (
  root: string,
  item: Shipped,
  fallback: (name: string) => Text | undefined,
): Licensed => {
  const folder = join(root, item.folder);

  const data = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as Record<
    string,
    unknown
  >;

  const license = normalize(stated(data));
  const chosen = choose(license);
  const own = filesMatching(folder, LICENSE_FILE);
  const kept = own.length ? undefined : fallback(item.name);
  const texts = kept ? [kept] : own;
  const flags = flagsOf(license, chosen, own).filter((flag) => !(kept && flag.kind === 'no-text'));

  return {
    name: item.name,
    version: item.version,
    license,
    chosen,
    copyright: copyrightOf(texts, data),
    texts,
    notices: filesMatching(folder, NOTICE_FILE),
    flags,
  };
};
