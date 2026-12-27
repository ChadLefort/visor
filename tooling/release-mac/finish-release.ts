import { copyFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  WINDOWS_DOWNLOADS,
  windowsSilentName,
  windowsZipName,
} from '@visor/shared/build/desktop-runtime';
import { terminalPackageName } from '@visor/shared/build/terminal-package.node';
import { GITHUB } from '@visor/shared/site';

import { listedChecksum } from '../release/listed-checksum';
import { releaseFiles, withChecksums } from '../release/release-files';
import { checkedDigest, fileDigest } from './file-checksums';
import type { Github } from './github-release';

const SUMS = 'SHA256SUMS';
const PACKED_FROM = /^# ([0-9a-f]{7,40})\n/;

type Finish = {
  github: Github;
  tag: string;
  commit: string;
  version: string;
  notes: string;
  directory: string;
  built: string | undefined;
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

type Names = { others: readonly string[]; promised: readonly string[] };

const takeFromGithub = async (
  { github, tag, commit, directory }: Finish,
  { others, promised }: Names,
) => {
  await github.waitForRun(tag, commit);

  const { assets } = await github.draft(tag);

  requireNames(assets, others, promised);

  const toDownload = await differing(others, directory, assets);

  if (toDownload.length) {
    console.log(`Downloading GitHub's half of ${tag}...`);
    await github.download(tag, toDownload, directory);
  }

  return assets;
};

// oxlint-disable-next-line visor/comments -- VMs and the Windows app refuse a terminal download they weren't built with
const requireOneBuild = async (folder: string, { version, commit }: Finish) => {
  const beside = (name: string) => Bun.file(join(folder, `${name}.sha256`)).text();

  const windows = await Promise.all(
    [windowsZipName(version), windowsSilentName(version), ...Object.values(WINDOWS_DOWNLOADS)].map(
      beside,
    ),
  );

  for (const platform of ['linux-x64', 'linux-arm64'] as const) {
    const name = terminalPackageName(version, platform);
    const checksum = await beside(name);
    const digest = listedChecksum(checksum, name);

    const packed = PACKED_FROM.exec(checksum)?.[1];

    if (!packed || !commit.startsWith(packed)) {
      throw new Error(`${name} wasn't packed from ${commit}.`);
    }

    if (!digest || !windows.every((checksums) => checksums.includes(digest))) {
      throw new Error(
        `The Windows app was built with another ${name}. Build it again beside this one.`,
      );
    }
  }
};

const takeFromFolder = async (release: Finish, { others, promised }: Names, folder: string) => {
  const { github, tag, version, notes, directory } = release;

  await requireOneBuild(folder, release);

  for (const name of others) await copyFile(join(folder, name), join(directory, name));

  if (!(await github.refusePublished(tag))) {
    await github.createDraft(tag, `Visor ${version}`, notes);
  }

  const { assets } = await github.draft(tag);

  requireNames(assets, [], promised);

  return assets;
};

export const finishRelease = async (release: Finish) => {
  const { github, tag, commit, version, directory, built, draftOnly } = release;
  const files = releaseFiles(version);
  const names = [...files.mac, ...files.github];
  const promised = [...withChecksums(names), SUMS];
  const wanted = { others: withChecksums(files.github), promised };

  const assets = await (built
    ? takeFromFolder(release, wanted, built)
    : takeFromGithub(release, wanted));

  await writeSums(names, directory);

  const toUpload = await differing(promised, directory, assets);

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
