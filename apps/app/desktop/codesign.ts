import { capture } from '../src/server/processes/capture';
import { SYSTEM_PATH } from './identity';

/** A certificate's SHA-1 hash and the keychain file that holds its key. */
export type SigningIdentity = { hash: string; keychain: string };

export type CodesignRun = (args: string[]) => Promise<{ code: number; stderr: string }>;

const runCodesign: CodesignRun = (args) =>
  capture(['/usr/bin/codesign', ...args], { env: { PATH: SYSTEM_PATH } });

const codesign = async (args: string[], failure: string, run = runCodesign) => {
  const { code, stderr } = await run(args);

  if (code !== 0) throw new Error(`${failure}: ${stderr.slice(0, 2000)}`);
};

/** Signs `path` with `identity` from its own keychain file, or ad hoc without one. */
export const signCode = (
  path: string,
  what: string,
  {
    identity,
    flags = [],
    run,
  }: { identity?: SigningIdentity; flags?: string[]; run?: CodesignRun },
) =>
  codesign(
    [
      '--force',
      ...(identity ? ['--sign', identity.hash, '--keychain', identity.keychain] : ['--sign', '-']),
      ...flags,
      path,
    ],
    `Signing ${what} failed`,
    run,
  );

/** Signs `path` ad hoc; `flags` are codesign's own, such as `--identifier`. */
export const adHocSign = (path: string, what: string, flags: string[] = []) =>
  signCode(path, what, { flags });

/** Checks the signature on `path`, and on everything inside it when `deep`. */
export const verifySignature = (
  path: string,
  what: string,
  { deep = false, run }: { deep?: boolean; run?: CodesignRun } = {},
) =>
  codesign(
    ['--verify', ...(deep ? ['--deep'] : []), '--strict', path],
    `Verifying ${what} failed`,
    run,
  );
