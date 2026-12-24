import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { RELEASE } from '@visor/app/desktop/stage-layout';
import {
  APP_NAME,
  NATIVE_BUNDLE_ID,
  NATIVE_KEYCHAIN_SERVICE,
} from '@visor/shared/build/desktop-runtime';

import { ROOT } from '../repo';
import { keptDerivedData } from './xcode';

const DEFAULT_OUTPUT = join(ROOT, 'apps/app', RELEASE);

export type BuildCommand = {
  kind: 'build';
  identity?: string;
  adHoc: boolean;
  localSigning: boolean;
  name: string;
  bundleId: string;
  keychainService: string;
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

const NOTARIZE_USAGE =
  'Usage: bun run mac:release notarize <path.dmg|path.app> [--notary-profile <profile>]';

const NOTARY_PROFILE = { 'notary-profile': { type: 'string' } } as const;

const BUILD_OPTIONS = {
  ...NOTARY_PROFILE,
  identity: { type: 'string' },
  'ad-hoc': { type: 'boolean', default: false },
  'local-signing': { type: 'boolean', default: false },
  name: { type: 'string', default: APP_NAME },
  'bundle-id': { type: 'string', default: NATIVE_BUNDLE_ID },
  'keychain-service': { type: 'string', default: NATIVE_KEYCHAIN_SERVICE },
  output: { type: 'string', default: DEFAULT_OUTPUT },
  'derived-data': { type: 'string' },
  payload: { type: 'string' },
  notarize: { type: 'boolean', default: false },
  'no-notarize': { type: 'boolean', default: false },
  'dry-run': { type: 'boolean', default: false },
} as const;

const parseNotarizeArgs = (args: string[], env: NodeJS.ProcessEnv): NotarizeCommand => {
  const { values, positionals } = parseArgs({
    args,
    options: NOTARY_PROFILE,
    allowPositionals: true,
  });

  const [target, extra] = positionals;

  if (!target || extra !== undefined) throw new Error(NOTARIZE_USAGE);

  return {
    kind: 'notarize',
    target: resolve(target),
    notaryProfile: values['notary-profile'] ?? env.APPLE_NOTARY_PROFILE,
  };
};

const parseBuildArgs = (args: string[], env: NodeJS.ProcessEnv): BuildCommand => {
  const { values } = parseArgs({ args, options: BUILD_OPTIONS });
  const { notarize, payload } = values;
  const localSigning = values['local-signing'];
  const identity = values.identity ?? (localSigning ? undefined : env.VISOR_SIGN_IDENTITY);
  const adHoc = values['ad-hoc'];
  const dryRun = values['dry-run'];

  if (notarize && (values['no-notarize'] || dryRun)) {
    throw new Error('--notarize cannot be combined with --no-notarize or --dry-run.');
  }

  if (values.identity && localSigning) {
    throw new Error('--identity cannot be combined with --local-signing.');
  }

  if (!identity && !adHoc && !localSigning) {
    throw new Error(
      'Signing identity is required: pass --identity "<Developer ID Application: ...>", set VISOR_SIGN_IDENTITY, or pass --local-signing or --ad-hoc.',
    );
  }

  if (notarize && !identity) {
    throw new Error('Notarizing requires a Developer ID signing identity.');
  }

  return {
    kind: 'build',
    identity,
    adHoc,
    localSigning,
    name: values.name,
    bundleId: values['bundle-id'],
    keychainService: values['keychain-service'],
    output: resolve(values.output),
    derivedData: resolve(values['derived-data'] ?? keptDerivedData('visor-mac-release')),
    payload: payload && resolve(payload),
    notarize,
    dryRun,
    notaryProfile: values['notary-profile'] ?? env.APPLE_NOTARY_PROFILE,
  };
};

export const parseMacReleaseArgs = (
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): ReleaseCommand => {
  if (args.includes('-h') || args.includes('--help')) return { kind: 'help' };

  if (args[0] === 'notarize') return parseNotarizeArgs(args.slice(1), env);

  return parseBuildArgs(args, env);
};
