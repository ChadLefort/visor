import { expect, test } from 'bun:test';
import { chmod, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';

import {
  WINDOWS_DOWNLOADS,
  windowsSilentName,
  windowsZipName,
} from '@visor/shared/build/desktop-runtime';
import { terminalPackageName } from '@visor/shared/build/terminal-package.node';
import { downloadsFor } from '@visor/site/src/download/release.fixture';
import { LATEST_RELEASE } from '@visor/site/src/links';
import { temporaryDirectories } from '@visor/testing/temporary/temporary.fixture';
import * as z from 'zod/mini';

import { visorCask, visorCliCask } from './homebrew-cask';
import { releaseFiles, withChecksums } from './release-files';
import { REQUIRED_SECRETS } from './required-secrets';

const root = join(import.meta.dir, '../..');
const read = (path: string) => Bun.file(join(root, path)).text();

const text = await read('.github/workflows/release.yml');
const trial = await read('.github/workflows/windows.yml');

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

const { github, mac } = releaseFiles('<version>');
const files = [...github, ...mac];

const temporary = temporaryDirectories('visor-release-workflow-');

const runStep = (name: string, cwd: string, env: Record<string, string>) => {
  const script = steps.find((step) => step.name === name)?.run ?? 'exit 1';

  const { exitCode, stdout } = Bun.spawnSync(['bash', '-e', '-o', 'pipefail', '-c', script], {
    cwd,
    env: { ...process.env, ...env },
  });

  return { passed: exitCode === 0, output: stdout.toString() };
};

const PAGES = [
  'README.md',
  'apps/site/src/content/docs/docs/install/macos.md',
  'apps/site/src/content/docs/docs/install/linux.md',
  'apps/site/src/content/docs/docs/install/windows.md',
  'apps/site/src/content/docs/docs/install/terminal.md',
  'apps/site/src/content/docs/docs/frame/overview.md',
  'apps/site/src/content/docs/docs/using/vms.md',
];

test('the release uploads exactly the files the docs name', async () => {
  const named = (await Promise.all(PAGES.map(read)))
    .flatMap((page) => page.match(/[\w.-]*<version>[\w.-]*/g) ?? [])
    .map((name) => name.replace(/\.sha256$/, ''));

  const forPeople = files.filter((name) => name.includes('<version>'));

  expect(forPeople.toSorted()).toEqual([...new Set(named)].toSorted());
});

const caskFile = (cask: string) =>
  basename(/^ {2}url "(.+)"$/m.exec(cask)?.[1] ?? '').replaceAll('#{version}', '<version>');

test('the Homebrew casks install the files the release uploads', () => {
  const none = '0'.repeat(64);
  const app = caskFile(visorCask({ version: '0.1.0', sha256: none }));

  const cli = caskFile(
    visorCliCask({
      version: '0.1.0',
      sha256: { 'macos-arm64': none, 'linux-arm64': none, 'linux-x64': none },
    }),
  );

  expect(files).toContain(app);

  for (const [os, arch] of [
    ['macos', 'arm64'],
    ['linux', 'arm64'],
    ['linux', 'x64'],
  ] as const) {
    expect(files).toContain(cli.replace('#{os}', os).replace('#{arch}', arch));
  }
});

test('the app downloads the copies for VMs and WSL that the release uploads', () => {
  for (const platform of ['linux-arm64', 'linux-x64'] as const) {
    expect(files).toContain(terminalPackageName('<version>', platform));
  }
});

test('the release uploads what the Windows build writes, and what its silent installer downloads', () => {
  for (const name of [
    windowsZipName('<version>'),
    windowsSilentName('<version>'),
    ...Object.values(WINDOWS_DOWNLOADS),
  ]) {
    expect(files).toContain(name);
  }
});

test("the site's download buttons find each package in the release", async () => {
  const assets = files.map((name) => ({
    name: name.replace('<version>', '0.1.0'),
    browser_download_url: name,
  }));

  const links = Object.values(await downloadsFor(assets));

  expect(links).not.toContain(LATEST_RELEASE);
  expect(links).not.toContain(undefined);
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

test("the tag's version names the files GitHub builds", async () => {
  const directory = await temporary();
  const output = join(directory, 'output');

  const { version } = z
    .object({ version: z.string() })
    .parse(await Bun.file(join(root, 'apps/app/package.json')).json());

  const checked = runStep('Check the tag, the version and the notes', root, {
    GITHUB_REF_NAME: `v${version}`,
    GITHUB_OUTPUT: output,
    RUNNER_TEMP: directory,
  });

  expect(checked).toEqual({ passed: true, output: '' });
  expect(await Bun.file(output).text()).toBe(
    `version=${version}\nfiles=${releaseFiles(version).github.join(' ')}\n`,
  );
});

test("the draft gets GitHub's files only when each is there, alone and whole", async () => {
  const directory = await temporary();
  const names = releaseFiles('0.1.0').github;
  const [first = ''] = names;
  const check = () => runStep('Check the files', directory, { FILES: names.join(' ') });

  for (const name of names) {
    const digest = new Bun.CryptoHasher('sha256').update(name).digest('hex');

    await Bun.write(join(directory, name), name);
    await Bun.write(join(directory, `${name}.sha256`), `${digest}  ${name}\n`);
  }

  expect(check().passed).toBe(true);

  await Bun.write(join(directory, 'extra.txt'), '');
  expect(check().passed).toBe(false);
  await rm(join(directory, 'extra.txt'));

  await Bun.write(join(directory, first), 'cut short');
  expect(check().passed).toBe(false);

  for (const name of withChecksums([first])) await rm(join(directory, name));

  expect(check().passed).toBe(false);
});

test('a release is drafted only while its tag still names the commit it was built from', async () => {
  const directory = await temporary();
  const calls = join(directory, 'calls');

  await Bun.write(
    join(directory, 'gh'),
    `#!/bin/sh\necho "$1 $2" >> "${calls}"\n[ "$1 $2" = "release view" ] && echo true\n[ "$1" = api ] && echo built\nexit 0\n`,
  );
  await chmod(join(directory, 'gh'), 0o755);

  const draft = async (commit: string) => {
    await Bun.write(calls, '');

    const { passed } = runStep('Draft the release', directory, {
      PATH: `${directory}:${process.env.PATH}`,
      GITHUB_REF_NAME: 'v0.1.0',
      GITHUB_REPOSITORY: 'aperture/visor',
      GITHUB_SHA: commit,
      VERSION: '0.1.0',
    });

    const made = (await Bun.file(calls).text()).split('\n');

    return { passed, changed: made.filter((call) => /^release (delete|create)$/.test(call)) };
  };

  expect(await draft('built')).toEqual({
    passed: true,
    changed: ['release delete', 'release create'],
  });
  expect(await draft('older')).toEqual({ passed: false, changed: [] });
});

test('GitHub only drafts a release', () => {
  expect(text).not.toContain('--draft=false');
});

test('no job waits for a GitHub Mac', () => {
  const runners = Object.values(workflow.jobs).map((job) => job['runs-on']);

  expect(runners.filter((runner) => !/^(?:ubuntu|windows)-/.test(runner))).toEqual([]);
});

test('it starts only by hand, and only the draft job, which runs no checkout, writes', () => {
  const writers = Object.entries(workflow.jobs).filter(([, job]) =>
    Object.values(job.permissions ?? {}).includes('write'),
  );

  expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch']);
  expect(workflow.permissions).toEqual({});
  expect(writers.map(([name]) => name)).toEqual(['draft']);
  expect(writers[0]?.[1].steps.some((step) => step.uses?.startsWith('actions/checkout'))).toBe(
    false,
  );
});

test('the Windows trial build starts only by hand, and can change nothing', () => {
  const { on, permissions, jobs } = WorkflowSchema.parse(Bun.YAML.parse(trial));

  expect(Object.keys(on)).toEqual(['workflow_dispatch']);
  expect(permissions).toEqual({});
  expect(trial).not.toContain('secrets.');

  for (const job of Object.values(jobs)) expect(job.permissions).toEqual({ contents: 'read' });
});

test.each([
  ['release', text],
  ['Windows trial', trial],
])(
  'every action of the %s workflow is pinned to a commit, with its version beside it',
  (_, workflowText) => {
    const uses = [...workflowText.matchAll(/^\s*(?:- )?uses: (.+)$/gm)].map((match) => match[1]);

    expect(uses.length).toBeGreaterThan(0);

    for (const action of uses) expect(action).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40} # v\d/);
  },
);

test("CHANGELOG.md has the notes for the app's version, which the tag must match", async () => {
  const { version } = z
    .object({ version: z.string() })
    .parse(await Bun.file(join(root, 'apps/app/package.json')).json());

  expect((await read('CHANGELOG.md')).split('\n')).toContain(`## ${version}`);
});

test('visor --version says the same version as the apps', async () => {
  const [app, cli] = await Promise.all(
    ['app', 'cli'].map((name) => Bun.file(join(root, 'apps', name, 'package.json')).json()),
  );

  expect(cli.version).toBe(app.version);
});
