import { join } from 'node:path';

import { GITHUB } from '@visor/shared/site';

import { releaseFiles, withChecksums } from '../release/release-files';
import { checkedDigest, fileDigest } from './file-checksums';
import type { Github } from './github-release';

const SUMS = 'SHA256SUMS';

type Finish = {
  github: Github;
  tag: string;
  commit: string;
  version: string;
  directory: string;
  draftOnly: boolean;
};

type Assets = Awaited<ReturnType<Github['draft']>>['assets'];

// oxlint-disable-next-line visor/comments -- GitHub reports each upload's digest as sha256:<hex>
const differing = async (names: readonly string[], directory: string, assets: Assets) => {
  const digests = new Map(assets.map(({ name, digest }) => [name, digest]));

  const compared = await Promise.all(
    names.map(async (name) => ({
      name,
      same: digests.get(name) === `sha256:${await fileDigest(join(directory, name))}`,
    })),
  );

  return compared.filter(({ same }) => !same).map(({ name }) => name);
};

const requireNames = (assets: Assets, needed: readonly string[], allowed: readonly string[]) => {
  const held = assets.map(({ name }) => name);
  const missing = needed.filter((name) => !held.includes(name));
  const extra = held.filter((name) => !allowed.includes(name));

  if (missing.length || extra.length) {
    throw new Error(
      `The draft doesn't hold the promised files. Missing: ${missing.join(', ') || 'none'}. Not promised: ${extra.join(', ') || 'none'}.`,
    );
  }
};

const writeSums = async (names: readonly string[], directory: string) => {
  const lines: string[] = [];

  for (const name of names) {
    const digest = await checkedDigest(join(directory, name));

    if (!digest) throw new Error(`${name} doesn't match its .sha256 in ${directory}.`);

    lines.push(`${digest}  ${name}\n`);
  }

  await Bun.write(join(directory, SUMS), lines.join(''));
};

/** Adds the Mac's files to GitHub's draft, checks the whole release and publishes it as latest. */
export const finishRelease = async (release: Finish) => {
  const { github, tag, commit, version, directory, draftOnly } = release;
  const files = releaseFiles(version);
  const names = [...files.mac, ...files.github];
  const promised = [...withChecksums(names), SUMS];
  const fromGithub = withChecksums(files.github);

  await github.waitForRun(tag, commit);

  const { assets } = await github.draft(tag);

  requireNames(assets, fromGithub, promised);

  const toDownload = await differing(fromGithub, directory, assets);

  if (toDownload.length) {
    console.log(`Downloading GitHub's half of ${tag}...`);
    await github.download(tag, toDownload, directory);
  }

  await writeSums(names, directory);

  const own = [...withChecksums(files.mac), SUMS];
  const toUpload = await differing(own, directory, assets);

  if (toUpload.length) {
    console.log(`Uploading ${toUpload.join(', ')}...`);
    await github.draft(tag);
    await github.upload(
      tag,
      toUpload.map((name) => join(directory, name)),
    );
  }

  const complete = await github.draft(tag);

  requireNames(complete.assets, promised, promised);

  const wrong = await differing(promised, directory, complete.assets);

  if (wrong.length) throw new Error(`GitHub holds other bytes for ${wrong.join(', ')}.`);

  if ((await github.tagCommit(tag)) !== commit) {
    throw new Error(`${tag} moved to another commit while its release was built.`);
  }

  if (draftOnly) return { published: false, url: complete.url };

  await github.publish(tag);

  return { published: true, url: `${GITHUB}/releases/tag/${tag}` };
};
