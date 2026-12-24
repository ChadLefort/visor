import { expect, test } from 'bun:test';
import { basename, join } from 'node:path';

import { terminalPackageName } from '@visor/shared/build/terminal-package.node';
import { downloadsFor } from '@visor/site/src/download/release.fixture';
import { LATEST_RELEASE } from '@visor/site/src/links';
import * as z from 'zod/mini';

import { visorCask } from './homebrew-cask';
import { REQUIRED_SECRETS } from './required-secrets';

const root = join(import.meta.dir, '../..');
const read = (path: string) => Bun.file(join(root, path)).text();

const text = await read('.github/workflows/release.yml');

const StepSchema = z.object({
  name: z.optional(z.string()),
  run: z.optional(z.string()),
  uses: z.optional(z.string()),
  env: z.optional(z.record(z.string(), z.string())),
});

const WorkflowSchema = z.object({
  on: z.record(z.string(), z.unknown()),
  permissions: z.record(z.string(), z.string()),
  jobs: z.record(
    z.string(),
    z.object({
      'runs-on': z.string(),
      environment: z.optional(z.string()),
      permissions: z.optional(z.record(z.string(), z.string())),
      steps: z.array(StepSchema),
    }),
  ),
});

const workflow = WorkflowSchema.parse(Bun.YAML.parse(text));
const steps = Object.values(workflow.jobs).flatMap((job) => job.steps);

const files = (steps.find((step) => step.env?.FILES)?.env?.FILES ?? '').split(/\s+/);

const PAGES = [
  'README.md',
  'apps/site/src/content/docs/docs/install/macos.md',
  'apps/site/src/content/docs/docs/install/linux.md',
  'apps/site/src/content/docs/docs/install/terminal.md',
  'apps/site/src/content/docs/docs/frame/overview.md',
  'apps/site/src/content/docs/docs/using/vms.md',
];

test('the release uploads exactly the files the docs name', async () => {
  const named = (await Promise.all(PAGES.map(read)))
    .flatMap((page) => page.match(/[\w.-]*<version>[\w.-]*/g) ?? [])
    .map((name) => name.replace(/\.sha256$/, ''));

  expect(files.toSorted()).toEqual([...new Set(named)].toSorted());
});

test('the Homebrew cask installs the DMG the release uploads', () => {
  const cask = visorCask({ version: '0.1.0', sha256: '0'.repeat(64) });
  const url = /^ {2}url "(.+)"$/m.exec(cask)?.[1] ?? '';

  expect(files).toContain(basename(url).replaceAll('#{version}', '<version>'));
});

test('the app downloads the copies for VMs that the release uploads', () => {
  for (const platform of ['linux-arm64', 'linux-x64'] as const) {
    expect(files).toContain(terminalPackageName('<version>', platform));
  }
});

test("the site's download buttons find each package in the release", async () => {
  const assets = files.map((name) => ({
    name: name.replace('<version>', '0.1.0'),
    browser_download_url: name,
  }));

  const links = Object.values(await downloadsFor(assets));

  expect(links).not.toContain(LATEST_RELEASE);
  expect(new Set(links).size).toBe(links.length);
});

const used = [
  ...new Set([...text.matchAll(/\bsecrets\.([A-Z][A-Z0-9_]+)/g)].map((match) => match[1])),
];

test('the secrets the header lists are the ones the jobs use', () => {
  const header = text.slice(0, text.indexOf('\nname:'));
  const listed = [...header.matchAll(/^# {3}([A-Z][A-Z0-9_]+) {2}/gm)].map((match) => match[1]);

  expect(listed.toSorted()).toEqual(used.toSorted());
});

test('release:secrets sets the secrets the jobs use', async () => {
  const script = await read('tooling/release/release-secrets.ts');
  const set = [...script.matchAll(/\bsetSecret\('([A-Z][A-Z0-9_]+)'/g)].map((match) => match[1]);

  expect([...new Set(set)].toSorted()).toEqual(used.toSorted());
});

test('the jobs check the secrets release:secrets says a release needs, before they build', () => {
  const checks = Object.values(workflow.jobs).flatMap(({ steps: [first] }) =>
    /^Check the .*secrets$/.test(first?.name ?? '') ? [first] : [],
  );

  const checked = checks.flatMap(({ env }) => Object.keys(env ?? {}));

  expect(checked.toSorted()).toEqual([...REQUIRED_SECRETS].toSorted());

  for (const { env, run } of checks) {
    for (const name of Object.keys(env ?? {})) {
      expect(run).toContain(name);
    }
  }
});

test('only a job in the release environment, which the owner approves, reads a secret', () => {
  const readers = Object.values(workflow.jobs).filter((job) =>
    JSON.stringify(job.steps).includes('secrets.'),
  );

  expect(readers.length).toBeGreaterThan(0);

  for (const job of readers) {
    expect(job.environment).toBe('release');
  }
});

test.failing('no job waits for a GitHub Mac', () => {
  const runners = Object.values(workflow.jobs).map((job) => job['runs-on']);

  expect(runners.filter((runner) => !runner.startsWith('ubuntu-'))).toEqual([]);
});

test('only a tag starts it, and only the publish job, which runs no checkout, writes', () => {
  const writers = Object.entries(workflow.jobs).filter(([, job]) =>
    Object.values(job.permissions ?? {}).includes('write'),
  );

  expect(Object.keys(workflow.on)).toEqual(['push']);
  expect(workflow.permissions).toEqual({});
  expect(writers.map(([name]) => name)).toEqual(['publish']);
  expect(writers[0]?.[1].steps.some((step) => step.uses?.startsWith('actions/checkout'))).toBe(
    false,
  );
});

test('every action is pinned to a commit, with its version beside it', () => {
  const uses = [...text.matchAll(/^\s*(?:- )?uses: (.+)$/gm)].map((match) => match[1]);

  expect(uses.length).toBeGreaterThan(0);

  for (const action of uses) expect(action).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40} # v\d/);
});

test("CHANGELOG.md has the notes for the app's version, which the tag must match", async () => {
  const { version } = z
    .object({ version: z.string() })
    .parse(await Bun.file(join(root, 'apps/app/package.json')).json());

  expect((await read('CHANGELOG.md')).split('\n')).toContain(`## ${version}`);
});
