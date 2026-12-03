import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import * as z from 'zod/mini';

import type { Shipped } from './packages';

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
  license: string;
  chosen: string;
  copyright: string[];
  texts: Text[];
  notices: Text[];
  flags: Flag[];
};

const LicenseSchema = z.union([z.string(), z.object({ type: z.string() })]);

const PackageSchema = z.object({
  license: z.catch(z.optional(LicenseSchema), undefined),
  licenses: z.catch(z.optional(z.array(LicenseSchema)), undefined),
  author: z.catch(z.optional(z.union([z.string(), z.object({ name: z.string() })])), undefined),
});

type Package = z.infer<typeof PackageSchema>;

const licenseType = (license: z.infer<typeof LicenseSchema>) =>
  typeof license === 'string' ? license : license.type;

const stated = ({ license, licenses }: Package) => {
  if (license !== undefined) return licenseType(license);

  if (licenses) return licenses.map(licenseType).join(' OR ');

  return 'UNKNOWN';
};

const CANONICAL = new Map(
  [...PERMISSIVE, 'MPL-2.0', 'LGPL-2.1-or-later', 'LGPL-2.0-only', 'LGPL-2.1-only', 'OFL-1.1'].map(
    (id) => [id.toLowerCase(), id],
  ),
);

const normalize = (expression: string) =>
  expression
    .replaceAll(/\b(Apache|MPL)\s+(\d)/gi, '$1-$2')
    .replaceAll(/[\w.+-]+/g, (term) => CANONICAL.get(term.toLowerCase()) ?? term);

const terms = (expression: string) =>
  expression
    .replaceAll(/[()]/g, ' ')
    .split(/\s+(?:OR|AND|WITH)\s+|\s+/)
    .filter(Boolean);

const choose = (expression: string) => {
  const bare = expression.replace(/^\((.*)\)$/, '$1');

  if (!/\sOR\s/.test(bare) || /\sAND\s/.test(bare)) return expression;

  return bare.split(/\s+OR\s+/).find((option) => PERMISSIVE.has(option)) ?? expression;
};

const authorName = (author: Package['author']) =>
  typeof author === 'string' ? author.replace(/\s*[<(].*$/, '') : author?.name;

const COPYRIGHT_LINE =
  /^(?:[Cc]opyright|COPYRIGHT)\s+(?:\([cC]\)|©|\d|[A-Z])|^©\s*\d|^\([cC]\)\s*\d/;

// The GPL family's own copyright and the blanks licence templates leave for a holder.
const TEMPLATE =
  /COPYRIGHT AND PERMISSION|<(?:year|name|owner|copyright)[^>]*>|\[yyyy\]|\{yyyy\}|\[name of|Free Software Foundation/i;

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

const copyrightOf = (texts: Text[], data: Package) => {
  const lines = copyrightLines(texts).slice(0, 6);
  const author = authorName(data.author);

  return lines.length ? lines : author ? [`Copyright (c) ${author}`] : [];
};

const copyleftTerms = (expression: string) => {
  if (expression.includes('LGPL')) {
    return `${expression}: the LGPL part must stay replaceable by the user, and its source (or a written offer of it) must come with the download`;
  }

  if (expression.includes('MPL')) {
    return `${expression}: file-level copyleft. Visor ships the files unchanged; where they're bundled or minified, the download must say where their source is, which this file does by naming the npm release, and a changed file would have to stay MPL`;
  }

  return `${expression} is copyleft: shipping it may put Visor's own code under its terms`;
};

const flagsOf = (license: string, chosen: string, texts: Text[]): Flag[] => {
  const flags: Flag[] = [];

  if (license === 'UNKNOWN') {
    flags.push({ kind: 'no-licence', why: 'package.json names no licence' });
  } else if (COPYLEFT.test(chosen)) flags.push({ kind: 'copyleft', why: copyleftTerms(chosen) });
  else if (terms(chosen).some((term) => !PERMISSIVE.has(term) && term !== 'LLVM-exception')) {
    flags.push({ kind: 'unusual', why: `${chosen} isn't one of the common permissive licences` });
  }

  if (chosen !== license) {
    flags.push({ kind: 'dual', why: `offered as ${license}; Visor takes ${chosen}` });
  }

  if (!texts.length && license !== 'UNKNOWN') {
    flags.push({ kind: 'no-text', why: 'the package ships no licence text' });
  }

  return flags;
};

const filesIn = (directory: string, pattern: RegExp, prefix = '') =>
  readdirSync(directory, { withFileTypes: true })
    .filter((item) => item.isFile() && pattern.test(item.name))
    .map((item) => item.name)
    .sort()
    .map((file) => ({
      file: `${prefix}${file}`,
      // Git checks out text with LF endings, so a CRLF licence would make the file differ.
      text: readFileSync(join(directory, file), 'utf8').replaceAll(/\r\n?/g, '\n').trim(),
    }));

const filesMatching = (directory: string, pattern: RegExp) => {
  const vendor = join(directory, 'vendor');

  const vendored = existsSync(vendor)
    ? readdirSync(vendor, { withFileTypes: true })
        .filter((item) => item.isDirectory())
        .map((item) => item.name)
        .sort()
        .flatMap((name) => filesIn(join(vendor, name), pattern, `vendor/${name}/`))
    : [];

  return [...filesIn(directory, pattern), ...vendored];
};

export const readLicense = (
  root: string,
  item: Shipped,
  fallback: (name: string) => Text | undefined,
): Licensed => {
  const directory = join(root, item.folder);

  const data = PackageSchema.parse(
    JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')),
  );

  const license = normalize(stated(data));
  const chosen = choose(license);
  const own = filesMatching(directory, LICENSE_FILE);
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
    notices: filesMatching(directory, NOTICE_FILE),
    flags,
  };
};
