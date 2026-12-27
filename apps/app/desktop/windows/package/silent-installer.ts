import { join } from 'node:path';

import { sha256 } from '@visor/app/desktop/runtime-integrity';
import {
  APP_NAME,
  BUNDLE_ID,
  WINDOWS_DOWNLOADS,
  windowsSilentName,
} from '@visor/shared/build/desktop-runtime';
import { releaseDownload } from '@visor/shared/site';
import * as z from 'zod/mini';

// oxlint-disable-next-line visor/comments -- the Electrobun that hutch.config.ts pins comes without this program
const INSTALLER = {
  url: 'https://github.com/blackboardsh/electrobun/releases/download/v2.0.8/electrobun-core-win-x64.tar.gz',
  sha256: '88b56c61a89f2a9c15af874a376f22382d7e5a9fb7caefa0f13763cfd7ad0ced',
  file: 'headless-installer.exe',
};

const SLOT_START = Buffer.from('ELECTROBUN_HEADLESS_CONFIG_V1_START');
const SLOT_END = Buffer.from('ELECTROBUN_HEADLESS_CONFIG_V1_END');
const LENGTH_BYTES = 8;
const ROOM = 1024 * 1024;

const slotsIn = (program: Buffer) => {
  const slots: number[] = [];

  for (let at = program.indexOf(SLOT_START); at >= 0; at = program.indexOf(SLOT_START, at + 1)) {
    const slot = at + SLOT_START.length;
    const end = slot + LENGTH_BYTES + ROOM;

    if (program.subarray(end, end + SLOT_END.length).equals(SLOT_END)) slots.push(slot);
  }

  return slots;
};

// oxlint-disable-next-line visor/comments -- the program reads its settings from a space its maker left in it
const withSettings = (installer: Uint8Array, settings: object) => {
  const program = Buffer.from(installer);
  const [slot, ...others] = slotsIn(program);
  const text = Buffer.from(JSON.stringify(settings));

  if (slot === undefined || others.length) {
    throw new Error(`${INSTALLER.file} should have room for its settings exactly once.`);
  }

  program.writeBigUInt64LE(BigInt(text.length), slot);
  text.copy(program, slot + LENGTH_BYTES);

  return program;
};

const downloadInstaller = async () => {
  const response = await fetch(INSTALLER.url);
  const archive = await response.bytes();

  if (!response.ok || sha256(archive) !== INSTALLER.sha256) {
    throw new Error(`${INSTALLER.url} answered ${response.status} with another file than pinned.`);
  }

  const tar = Bun.spawn(['tar', '-xzOf', '-', INSTALLER.file], { stdin: archive });
  const [program, code] = await Promise.all([new Response(tar.stdout).bytes(), tar.exited]);

  if (code !== 0) throw new Error(`Couldn't unpack ${INSTALLER.file}.`);

  return program;
};

const ManifestSchema = z.looseObject({
  hash: z.string(),
  channel: z.string(),
  platform: z.string(),
  arch: z.string(),
  artifact: z.object({ file: z.literal(WINDOWS_DOWNLOADS.app) }),
});

const ChecksumSchema = z.object({ hash: z.string(), tarSha256: z.string(), tarSize: z.number() });

const readJson = <T extends z.ZodMiniType>(schema: T, path: string): Promise<z.infer<T>> =>
  Bun.file(path)
    .json()
    .then((value) => schema.parse(value));

export const silentInstall = async (
  artifacts: string,
  version: string,
  installer: () => Promise<Uint8Array> = downloadInstaller,
) => {
  const [manifest, { hash, ...integrity }] = await Promise.all([
    readJson(ManifestSchema, join(artifacts, WINDOWS_DOWNLOADS.manifest)),
    readJson(ChecksumSchema, join(artifacts, 'stable-win-x64-checksum.json')),
  ]);

  if (hash !== manifest.hash) throw new Error('Electrobun described two different builds.');

  const { channel, platform, arch, artifact } = manifest;

  const settings = {
    schemaVersion: 1,
    name: APP_NAME,
    identifier: BUNDLE_ID,
    channel,
    platform,
    arch,
    baseUrl: releaseDownload(version),
  };

  return {
    [windowsSilentName(version)]: withSettings(await installer(), settings),
    [WINDOWS_DOWNLOADS.manifest]: Buffer.from(
      JSON.stringify({ ...manifest, artifact: { ...artifact, ...integrity } }),
    ),
    [WINDOWS_DOWNLOADS.app]: await Bun.file(join(artifacts, WINDOWS_DOWNLOADS.app)).bytes(),
  };
};
