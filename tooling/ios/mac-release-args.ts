import { join, resolve } from 'node:path';

import { RELEASE } from '@visor/app/desktop/stage-layout';
import { NATIVE_BUNDLE_ID } from '@visor/shared/build/desktop-runtime';

import { ROOT } from '../repo';
import { keptDerivedData } from './xcode';

const DEFAULT_OUTPUT = join(ROOT, 'apps/app', RELEASE);

export type BuildCommand = {
  kind: 'build';
  identity?: string;
  adHoc: boolean;
  bundleId: string;
  output: string;
  derivedData: string;
  payload?: string;
  notarize: boolean;
  dryRun: boolean;
  notaryProfile?: string;
};

export type NotarizeCommand = {
  kind: 'notarize';
  target: string;
  notaryProfile?: string;
};

export type HelpCommand = {
  kind: 'help';
};

export type ReleaseCommand = BuildCommand | NotarizeCommand | HelpCommand;

const takeValue = (args: readonly string[], index: number, flag: string) => {
  const value = args[index + 1];

  if (!value || value.startsWith('-')) {
    throw new Error(`${flag} requires a value.`);
  }

  return value;
};

const parseNotarizeArgs = (args: readonly string[], env: NodeJS.ProcessEnv): NotarizeCommand => {
  let target: string | undefined;
  let notaryProfile = env.APPLE_NOTARY_PROFILE;

  for (let index = 1; index < args.length; index++) {
    const arg = args[index] ?? '';

    if (arg === '--notary-profile') {
      notaryProfile = takeValue(args, index, arg);
      index++;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown notarize option: ${arg}`);
    } else if (!target) {
      target = resolve(arg);
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }

  if (!target) {
    throw new Error(
      'Usage: bun run mac:release notarize <path.dmg|path.app> [--notary-profile <profile>]',
    );
  }

  return { kind: 'notarize', target, notaryProfile };
};

const parseBuildArgs = (args: readonly string[], env: NodeJS.ProcessEnv): BuildCommand => {
  let identity = env.VISOR_SIGN_IDENTITY;
  let adHoc = false;
  let bundleId = NATIVE_BUNDLE_ID;
  let output = DEFAULT_OUTPUT;
  let derivedData = keptDerivedData('visor-mac-release');
  let payload: string | undefined;
  let notarize: boolean | undefined;
  let dryRun = false;
  let notaryProfile = env.APPLE_NOTARY_PROFILE;

  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? '';

    if (arg === '--identity') {
      identity = takeValue(args, index, arg);
      index++;
    } else if (arg === '--ad-hoc') {
      adHoc = true;
    } else if (arg === '--bundle-id') {
      bundleId = takeValue(args, index, arg);
      index++;
    } else if (arg === '--output') {
      output = resolve(takeValue(args, index, arg));
      index++;
    } else if (arg === '--derived-data') {
      derivedData = resolve(takeValue(args, index, arg));
      index++;
    } else if (arg === '--payload') {
      payload = resolve(takeValue(args, index, arg));
      index++;
    } else if (arg === '--notarize') {
      if (notarize === false || dryRun) {
        throw new Error('--notarize cannot be combined with --no-notarize or --dry-run.');
      }

      notarize = true;
    } else if (arg === '--no-notarize' || arg === '--dry-run') {
      if (notarize === true) {
        throw new Error(`--notarize cannot be combined with ${arg}.`);
      }

      if (arg === '--dry-run') dryRun = true;

      notarize = false;
    } else if (arg === '--notary-profile') {
      notaryProfile = takeValue(args, index, arg);
      index++;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  const shouldNotarize = notarize ?? false;

  if (!identity && !adHoc) {
    throw new Error(
      'Signing identity is required: pass --identity "<Developer ID Application: ...>", set VISOR_SIGN_IDENTITY, or pass --ad-hoc.',
    );
  }

  if (shouldNotarize && !identity) {
    throw new Error('Notarizing requires a Developer ID signing identity.');
  }

  return {
    kind: 'build',
    identity,
    adHoc,
    bundleId,
    output,
    derivedData,
    payload,
    notarize: shouldNotarize,
    dryRun,
    notaryProfile,
  };
};

export const parseMacReleaseArgs = (
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): ReleaseCommand => {
  if (args.includes('-h') || args.includes('--help')) return { kind: 'help' };

  if (args[0] === 'notarize') return parseNotarizeArgs(args, env);

  return parseBuildArgs(args, env);
};
