import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

import * as z from 'zod/mini';

import { checkoutFiles, git } from '../repo';

const root = join(import.meta.dir, '../..');

const ManifestSchema = z.object({ scripts: z.optional(z.record(z.string(), z.string())) });

const scriptsIn = async (directory: string) =>
  Object.keys(
    ManifestSchema.parse(await Bun.file(join(root, directory, 'package.json')).json()).scripts ??
      {},
  );

const PAGES = [
  'AGENTS.md',
  'DESIGN.md',
  'README.md',
  'SECURITY.md',
  'docs/**/*.md',
  '{apps,packages}/**/*.md',
  'apps/site/src/content/**/*.mdx',
].map((pattern) => new Bun.Glob(pattern));

const NOTICES_AND_VENDORED_SKILLS = [
  /(^|\/)THIRD-PARTY-NOTICES\.md$/,
  /^apps\/app\/desktop\/skills\/(?!visor-cli\/)/,
];

// oxlint-disable-next-line visor/comments -- Bun.Glob doesn't read .gitignore
// Git's list rather than a scan, so ignored files and node_modules stay out.
const pages = checkoutFiles(root)
  .filter(
    (page) =>
      PAGES.some((glob) => glob.match(page)) &&
      !NOTICES_AND_VENDORED_SKILLS.some((pattern) => pattern.test(page)),
  )
  .sort();

const COMMAND = /bun run (?:--cwd (\S+) )?([a-z][\w:-]*\w)/g;
const LINK = /\]\(([^)\s]+)\)/g;
const DOCS_PAGE = /^(?:https:\/\/visor\.chadlefort\.com)?\/docs\/([^#?]*)/;
const CODE = /`([^`\s]+)`/g;
const REPO_PATH = /^(?:\.github|apps|docs|packages|patches|tooling)\//;
const PATTERN = /[*{}<>$]/;

const WRITTEN_ON_DEMAND = new Set([
  'apps/app/perf/baseline-ios.json',
  'apps/app/perf/baseline-lighthouse.json',
]);

// oxlint-disable-next-line visor/comments -- Git matches a pattern ending in / only to a known directory
// A path that isn't there could be a file or a directory, so it's checked as both.
const ignored = (path: string) =>
  [path, `${path}/`].some((each) => git(root, ['check-ignore', '--quiet', each]) !== undefined);

const generated = (path: string) => WRITTEN_ON_DEMAND.has(path) || ignored(path);

const pageText = async (page: string) => Bun.file(join(root, page)).text();

test('finds the pages it checks', () => {
  expect(pages).toContain('AGENTS.md');
  expect(pages).toContain('DESIGN.md');
  expect(pages.some((page) => page.startsWith('apps/site/src/content/'))).toBe(true);
});

test('every bun run command the docs name is a script', async () => {
  const missing: string[] = [];

  for (const page of pages) {
    for (const [, directory = '.', name = ''] of (await pageText(page)).matchAll(COMMAND)) {
      const scripts = await scriptsIn(directory).catch((): string[] => []);

      if (!scripts.includes(name)) {
        missing.push(`${page}: bun run ${directory === '.' ? '' : `--cwd ${directory} `}${name}`);
      }
    }
  }

  expect(missing).toEqual([]);
});

test('every page of the docs a link names exists', async () => {
  const content = join(root, 'apps/site/src/content/docs/docs');
  const missing: string[] = [];

  for (const page of pages) {
    for (const [, target = ''] of (await pageText(page)).matchAll(LINK)) {
      const name = target.match(DOCS_PAGE)?.[1]?.replace(/\/$/, '');

      if (name && !['.md', '.mdx'].some((ending) => existsSync(join(content, name + ending)))) {
        missing.push(`${page}: ${target}`);
      }
    }
  }

  expect(missing).toEqual([]);
});

test('every link and repository path the docs name exists', async () => {
  const missing: string[] = [];

  for (const page of pages) {
    const text = await pageText(page);
    const here = dirname(page);

    for (const [, target = ''] of text.matchAll(LINK)) {
      const path = relative(root, join(root, here, target.replace(/[#?].*$/, '')));

      // oxlint-disable-next-line visor/comments -- GitHub serves links above the repository, like releases
      // Web links, anchors, site routes and GitHub's own pages aren't files here.
      if (/^(?:[a-z][\w+.-]*:|[#/])/.test(target) || path.startsWith('..')) continue;

      if (!existsSync(join(root, path)) && !generated(path)) missing.push(`${page}: ${target}`);
    }

    for (const [, path = ''] of text.matchAll(CODE)) {
      if (!REPO_PATH.test(path) || PATTERN.test(path)) continue;

      const found = existsSync(join(root, path)) || existsSync(join(root, here, path));

      if (!found && !generated(path)) missing.push(`${page}: ${path}`);
    }
  }

  expect(missing).toEqual([]);
});
