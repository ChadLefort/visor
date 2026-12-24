import { cp, mkdtemp, rm, statfs } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { notaryCredentials } from '@visor/app/desktop/notary-credentials';
import { capture } from '@visor/app/src/lib/processes/capture';
import * as z from 'zod/mini';

import { ZIG_VERSION } from '../ios/ghostty-pin';
import { zigVersion } from '../ios/ios-ghostty';
import { xcodeEnv } from '../ios/xcode';
import { developerIdentity } from '../release/developer-identity';
import { ROOT } from '../repo';
import type { Github } from './github-release';

const XCODE_VERSION = '27.3';
const NOTARY_PROFILE = 'visor-notary';
const BUILD_GB = 18;

const ManifestSchema = z.object({ engines: z.object({ bun: z.string() }) });

const requireAll = async (checks: readonly Promise<unknown>[]) => {
  const missing = (await Promise.allSettled(checks)).flatMap((check) =>
    check.status === 'rejected'
      ? [check.reason instanceof Error ? check.reason.message : String(check.reason)]
      : [],
  );

  if (missing.length) throw new Error(missing.join('\n'));
};

const requireXcode = async () => {
  const { stdout } = await capture(['/usr/bin/xcodebuild', '-version'], { env: xcodeEnv() });
  const version = /^Xcode (\S+)/.exec(stdout)?.[1];

  if (version !== XCODE_VERSION) {
    throw new Error(
      `The Mac app needs Xcode ${XCODE_VERSION}, and this Mac uses ${version ?? 'none'}: set DEVELOPER_DIR to it.`,
    );
  }
};

const requireZig = async () => {
  const version = zigVersion();

  if (version !== ZIG_VERSION) {
    throw new Error(
      `The terminal needs Zig ${ZIG_VERSION}, and this Mac has ${version ?? 'none'}: brew install zig.`,
    );
  }
};

const requireUv = async () => {
  if (!Bun.which('uvx')) throw new Error('Building the DMG needs uv: brew install uv.');
};

const requireBun = async () => {
  const { engines } = ManifestSchema.parse(await Bun.file(join(ROOT, 'package.json')).json());

  if (engines.bun !== `>=${Bun.version}`) {
    throw new Error(
      `A release ships the Bun that builds it, ${engines.bun.replace('>=', '')}, and this one is ${Bun.version}.`,
    );
  }
};

export const requireTools = (github: Github) =>
  requireAll([requireXcode(), requireZig(), requireUv(), requireBun(), github.requireWrite()]);

export const requireSpace = async () => {
  const { bavail, bsize } = await statfs(ROOT);
  const free = Math.floor((bavail * bsize) / 1e9);

  if (free < BUILD_GB) {
    throw new Error(`Building the Mac files needs ${BUILD_GB} GB free, and this Mac has ${free}.`);
  }
};

export type Signing = {
  options: readonly string[];
  env: NodeJS.ProcessEnv;
};

const findIdentity = async () => {
  const { stdout } = await capture([
    '/usr/bin/security',
    'find-identity',
    '-v',
    '-p',
    'codesigning',
  ]);

  return developerIdentity(stdout, process.env.VISOR_SIGN_IDENTITY);
};

// oxlint-disable-next-line visor/comments -- macOS asks for the key's use at its first signature
// Signing a throwaway program makes macOS ask now rather than in the middle of the build.
const trySigning = async (identity: string) => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-signing-'));
  const program = join(directory, 'program');

  console.log('If macOS asks to use the signing key, choose Always Allow.');

  try {
    await cp('/usr/bin/true', program);

    const { ok, stderr } = await capture([
      '/usr/bin/codesign',
      '--force',
      '--timestamp',
      '--options',
      'runtime',
      '--sign',
      identity,
      program,
    ]);

    if (!ok) throw new Error(`Signing with ${identity} failed: ${stderr.trim()}`);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

const signingIdentity = async () => {
  const identity = await findIdentity();

  await trySigning(identity);

  return identity;
};

const notaryEnvironment = (env: NodeJS.ProcessEnv) =>
  env.APPLE_NOTARY_PROFILE || (env.APPLE_ID && env.APPLE_APP_PASSWORD && env.APPLE_TEAM_ID)
    ? {}
    : { APPLE_NOTARY_PROFILE: NOTARY_PROFILE };

const requireNotary = async (env: NodeJS.ProcessEnv) => {
  const { ok } = await capture(
    ['/usr/bin/xcrun', 'notarytool', 'history', ...notaryCredentials(undefined, env)],
    { env },
  );

  if (!ok) {
    const signIn = env.APPLE_NOTARY_PROFILE
      ? `the notary profile ${env.APPLE_NOTARY_PROFILE}`
      : 'APPLE_ID, APPLE_APP_PASSWORD and APPLE_TEAM_ID';

    throw new Error(
      `Apple's notary service doesn't accept ${signIn}: save a profile with xcrun notarytool store-credentials ${NOTARY_PROFILE}.`,
    );
  }
};

export const developerIdSigning = async (): Promise<Signing> => {
  const notary = notaryEnvironment(process.env);
  const identity = signingIdentity();

  await requireAll([identity, requireNotary({ ...process.env, ...notary })]);

  return {
    options: ['--notarize'],
    env: { ...notary, VISOR_SIGN_IDENTITY: await identity },
  };
};
