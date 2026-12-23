import { capture } from '../src/lib/processes/capture';
import { SYSTEM_PATH } from './identity';

export type SigningIdentity = { hash: string; keychain: string };

export type CodesignRun = (args: string[]) => Promise<{ code: number; stderr: string }>;

export const identityArguments = (identity?: string | SigningIdentity) => {
  if (!identity) return ['--sign', '-'];

  if (typeof identity === 'string') return ['--sign', identity];

  return ['--sign', identity.hash, '--keychain', identity.keychain];
};

const runCodesign: CodesignRun = (args) =>
  capture(['/usr/bin/codesign', ...args], { env: { PATH: SYSTEM_PATH } });

const codesign = async (args: string[], failure: string, run = runCodesign) => {
  const { code, stderr } = await run(args);

  if (code !== 0) throw new Error(`${failure}: ${stderr.slice(0, 2000)}`);
};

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
    ['--force', ...identityArguments(identity), ...flags, path],
    `Signing ${what} failed`,
    run,
  );

export const adHocSign = (path: string, what: string, flags: string[] = []) =>
  signCode(path, what, { flags });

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
