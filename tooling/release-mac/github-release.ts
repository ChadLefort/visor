import { capture } from '@visor/app/src/lib/processes/capture';
import * as z from 'zod/mini';

import { REPOSITORY } from '../release/repository';
import { run } from '../repo';

const IN_REPOSITORY = ['--repo', REPOSITORY];

const ReleaseSchema = z.object({
  isDraft: z.boolean(),
  url: z.string(),
  assets: z.array(z.object({ name: z.string(), digest: z.nullish(z.string()) })),
});

const RunsSchema = z.array(
  z.object({
    databaseId: z.number(),
    headBranch: z.string(),
    status: z.string(),
    conclusion: z.nullish(z.string()),
    url: z.string(),
  }),
);

const COMMIT = /^[0-9a-f]{40}$/;

const createGh = (program: string) => {
  const run = (args: string[]) => capture([program, ...args]);

  const read = async (args: string[]) => {
    const { ok, stdout, stderr } = await run(args);

    if (!ok) throw new Error(`gh ${args.slice(0, 2).join(' ')} failed: ${stderr.trim()}`);

    return stdout;
  };

  return { program, run, read };
};

type Gh = ReturnType<typeof createGh>;

const repositoryCalls = (gh: Gh) => {
  const requireWrite = async () => {
    const allowed = await gh
      .read(['api', `repos/${REPOSITORY}`, '--jq', '.permissions.push'])
      .catch((error: unknown) => {
        throw new Error('gh must be signed in and reach GitHub: gh auth login.', { cause: error });
      });

    if (allowed.trim() !== 'true') {
      throw new Error(`gh must be signed in to an account that can write to ${REPOSITORY}.`);
    }
  };

  const tagCommit = async (tag: string) => {
    const { ok, stdout, stderr } = await gh.run([
      'api',
      `repos/${REPOSITORY}/commits/tags/${tag}`,
      '--jq',
      '.sha',
    ]);

    const commit = stdout.trim();

    if (!ok || !COMMIT.test(commit)) {
      throw new Error(`GitHub doesn't have the tag ${tag}: ${stderr.trim() || 'push it first'}.`);
    }

    return commit;
  };

  return { requireWrite, tagCommit };
};

const runCalls = (gh: Gh) => {
  const releaseRun = async (tag: string, commit: string) => {
    const listed = await gh.read([
      'run',
      'list',
      ...IN_REPOSITORY,
      '--workflow',
      'release.yml',
      '--commit',
      commit,
      '--json',
      'databaseId,headBranch,status,conclusion,url',
    ]);

    const found = RunsSchema.parse(JSON.parse(listed)).find(({ headBranch }) => headBranch === tag);

    if (!found) {
      throw new Error(
        `GitHub has no Release run for ${tag}: gh workflow run release.yml --ref ${tag}, or pass --built.`,
      );
    }

    const { status, conclusion, url } = found;

    if (status === 'completed' && conclusion !== 'success') {
      throw new Error(
        `GitHub's Release run is ${conclusion}: see ${url}, re-run it, then run this again.`,
      );
    }

    return found;
  };

  const waitForRun = async (tag: string, commit: string) => {
    const started = await releaseRun(tag, commit);

    if (started.status !== 'completed') {
      console.log(`Waiting for GitHub's half, which needs your approval: ${started.url}`);
      await run([gh.program, 'run', 'watch', String(started.databaseId), ...IN_REPOSITORY]);
    }

    const { status, url } = await releaseRun(tag, commit);

    if (status !== 'completed') {
      throw new Error(`GitHub's Release run is still ${status}: see ${url}, then run this again.`);
    }
  };

  return { releaseRun, waitForRun };
};

const releaseCalls = (gh: Gh) => {
  const find = async (tag: string) => {
    const { ok, stdout, stderr } = await gh.run([
      'release',
      'view',
      tag,
      ...IN_REPOSITORY,
      '--json',
      'isDraft,url,assets',
    ]);

    if (ok) return ReleaseSchema.parse(JSON.parse(stdout));

    if (/release not found/i.test(stderr)) return undefined;

    throw new Error(`gh release view failed: ${stderr.trim()}`);
  };

  const refusePublished = async (tag: string) => {
    const release = await find(tag);

    if (release && !release.isDraft) {
      throw new Error(`${tag} is already published, so it stays as it is: ${release.url}`);
    }

    return release;
  };

  const draft = async (tag: string) => {
    const release = await refusePublished(tag);

    if (!release) {
      throw new Error(`GitHub has no draft of ${tag}: re-run the tag's Release run.`);
    }

    return release;
  };

  const createDraft = (tag: string, title: string, notes: string) =>
    gh.read([
      'release',
      'create',
      tag,
      ...IN_REPOSITORY,
      '--draft',
      '--verify-tag',
      '--title',
      title,
      '--notes',
      notes,
    ]);

  const download = (tag: string, names: readonly string[], directory: string) =>
    gh.read([
      'release',
      'download',
      tag,
      ...IN_REPOSITORY,
      '--clobber',
      '--dir',
      directory,
      ...names.flatMap((name) => ['--pattern', name]),
    ]);

  const upload = (tag: string, paths: readonly string[]) =>
    gh.read(['release', 'upload', tag, ...paths, ...IN_REPOSITORY, '--clobber']);

  const publish = (tag: string) =>
    gh.read([
      'release',
      'edit',
      tag,
      ...IN_REPOSITORY,
      '--verify-tag',
      '--draft=false',
      '--latest',
    ]);

  return { refusePublished, draft, createDraft, download, upload, publish };
};

export const createGithub = (program = 'gh') => {
  const gh = createGh(program);

  return { ...repositoryCalls(gh), ...runCalls(gh), ...releaseCalls(gh) };
};

export type Github = ReturnType<typeof createGithub>;
