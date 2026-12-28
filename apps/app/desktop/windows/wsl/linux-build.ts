import { WINDOWS_BUILDS } from '@visor/shared/build/terminal-package.node';
import * as z from 'zod/mini';

const VERSION = String.raw`\d+\.\d+\.\d+(?:-[\w.]+)?`;

const Sha256Schema = z.string().check(z.regex(/^[0-9a-f]{64}$/));

export const LinuxBuildSchema = z.object({
  version: z.string().check(z.regex(new RegExp(`^${VERSION}$`))),
  sha256: z.object({ x64: Sha256Schema, arm64: Sha256Schema }),
});

export type LinuxBuild = z.infer<typeof LinuxBuildSchema>;

export const LINUX_BUILD_FILE = 'linux-build.json';

export type LinuxArch = keyof LinuxBuild['sha256'];

export const BUILDS = WINDOWS_BUILDS.directory;

const FOLDER = new RegExp(`^(${VERSION})-[0-9a-f]{12}$`);

export const buildFolder = ({ version, sha256 }: LinuxBuild, arch: LinuxArch) =>
  `${version}-${sha256[arch].slice(0, 12)}`;

const versionOf = (folder: string) => FOLDER.exec(folder)?.[1];

export const outdatedBuilds = (folders: readonly string[], own: string) => {
  const current = versionOf(own);

  return folders.filter((folder) => {
    const version = versionOf(folder);

    return (
      folder !== own &&
      version !== undefined &&
      current !== undefined &&
      Bun.semver.order(version, current) <= 0
    );
  });
};
