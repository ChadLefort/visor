// Writes the Homebrew cask for a published release into a checkout of the tap repository,
// ChadLefort/homebrew-visor, so `brew install --cask chadlefort/visor/visor` installs it. Run it
// once the release is public, then commit and push the tap:
//
//   bun run release:cask [version] [tap checkout]
//
// The version defaults to apps/app/package.json's, and the tap to ../homebrew-visor beside this
// repository. The checksum comes from the release's own `.sha256` beside the DMG, through `gh`.
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { GITHUB } from '../apps/site/src/links';
import { APP_NAME, BUNDLE_ID, MAC_APP } from '../packages/shared/src/desktop-runtime';
import { SITE_ORIGIN } from '../packages/shared/src/site';
import { ROOT } from './repo';

const dmg = (version: string) => `${APP_NAME}-${version}.dmg`;

export const visorCask = ({ version, sha256 }: { version: string; sha256: string }) => {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Not a release version: ${version}`);

  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error(`Not a SHA-256: ${sha256}`);

  return `cask "visor" do
  version "${version}"
  sha256 "${sha256}"

  url "${GITHUB}/releases/download/v#{version}/${dmg('#{version}')}"
  name "${APP_NAME}"
  desc "Local development dashboard that works tickets with coding agents"
  homepage "${SITE_ORIGIN}/"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on arch: :arm64
  depends_on macos: :sequoia

  app "${MAC_APP}"

  zap trash: [
    "~/.config/visor",
    "~/Library/Application Support/${BUNDLE_ID}",
  ]
end
`;
};

const releaseSha256 = (version: string) => {
  const name = `${dmg(version)}.sha256`;
  const repository = new URL(GITHUB).pathname.slice(1);

  const { exitCode, stdout, stderr } = Bun.spawnSync(
    [
      'gh',
      'release',
      'download',
      `v${version}`,
      '--repo',
      repository,
      '--pattern',
      name,
      '--output',
      '-',
    ],
    { stdout: 'pipe', stderr: 'pipe' },
  );

  if (exitCode !== 0) {
    throw new Error(`No ${name} in release v${version}: ${stderr.toString().trim()}`);
  }

  return stdout.toString().trim().split(/\s+/)[0] ?? '';
};

if (import.meta.main) {
  const [given, tapArg] = process.argv.slice(2);

  const app: unknown = await Bun.file(join(ROOT, 'apps/app/package.json')).json();

  if (
    typeof app !== 'object' ||
    app === null ||
    !('version' in app) ||
    typeof app.version !== 'string'
  ) {
    throw new Error('apps/app/package.json has no version.');
  }

  const version = given ?? app.version;

  const tap = resolve(tapArg ?? join(ROOT, '..', 'homebrew-visor'));
  const cask = join(tap, 'Casks', 'visor.rb');

  await mkdir(join(tap, 'Casks'), { recursive: true });
  await Bun.write(cask, visorCask({ version, sha256: releaseSha256(version) }));

  console.log(`Wrote ${cask} for v${version}. Commit and push the tap to publish it.`);
}
