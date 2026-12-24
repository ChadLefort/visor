import {
  APP_NAME,
  macDmgName,
  NATIVE_BUNDLE_ID,
  NATIVE_MAC_APP,
} from '@visor/shared/build/desktop-runtime';
import { GITHUB, SITE_ORIGIN } from '@visor/shared/site';

// oxlint-disable-next-line visor/comments -- Homebrew's name for macOS 27, the app's minimum
const MACOS = ':golden_gate';

export const visorCask = ({ version, sha256 }: { version: string; sha256: string }) => {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Not a release version: ${version}`);

  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error(`Not a SHA-256: ${sha256}`);

  return `cask "visor" do
  version "${version}"
  sha256 "${sha256}"

  url "${GITHUB}/releases/download/v#{version}/${macDmgName('#{version}')}"
  name "${APP_NAME}"
  desc "Local development dashboard that works tickets with coding agents"
  homepage "${SITE_ORIGIN}/"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on arch: :arm64
  depends_on macos: ${MACOS}

  app "${NATIVE_MAC_APP}"

  zap trash: [
    "~/.config/visor",
    "~/Library/Application Support/${NATIVE_BUNDLE_ID}",
    "~/Library/Caches/${NATIVE_BUNDLE_ID}",
    "~/Library/Preferences/${NATIVE_BUNDLE_ID}.plist",
  ]
end
`;
};

export const releaseSha256 = (version: string) => {
  const name = `${macDmgName(version)}.sha256`;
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
