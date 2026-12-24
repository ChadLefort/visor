import { github, mac } from './release-files.json';

const named = (patterns: readonly string[], version: string) =>
  patterns.map((pattern) => pattern.replace('<version>', version));

/** What a release holds, by who builds it: GitHub's Linux runners or the owner's Mac. */
export const releaseFiles = (version: string) => ({
  github: named(github, version),
  mac: named(mac, version),
});

export const withChecksums = (names: readonly string[]) =>
  names.flatMap((name) => [name, `${name}.sha256`]);
