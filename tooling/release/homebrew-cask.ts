import {
  APP_NAME,
  MAC_APP,
  macDmgName,
  NATIVE_BUNDLE_ID,
} from '@visor/shared/build/desktop-runtime';
import {
  HOMEBREW_TERMINAL,
  TERMINAL_PACKAGE,
  terminalPackageName,
} from '@visor/shared/build/terminal-package.node';
import type { TerminalPlatform } from '@visor/shared/build/terminal-package.node';
import { GITHUB, SITE_ORIGIN } from '@visor/shared/site';

import { listedChecksum } from './listed-checksum';
import { REPOSITORY } from './repository';

// oxlint-disable-next-line visor/comments -- Homebrew's name for macOS 27, the app's minimum
const MACOS = ':golden_gate';

const LIVECHECK = `livecheck do
    url :url
    strategy :github_latest
  end`;

const requireRelease = (version: string, sums: string[]) => {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Not a release version: ${version}`);

  for (const sum of sums) {
    if (!/^[0-9a-f]{64}$/.test(sum)) throw new Error(`Not a SHA-256: ${sum}`);
  }
};

export const visorCask = ({ version, sha256 }: { version: string; sha256: string }) => {
  requireRelease(version, [sha256]);

  return `cask "visor" do
  version "${version}"
  sha256 "${sha256}"

  url "${GITHUB}/releases/download/v#{version}/${macDmgName('#{version}')}"
  name "${APP_NAME}"
  desc "App for working with coding agents side by side"
  homepage "${SITE_ORIGIN}/"

  ${LIVECHECK}

  depends_on arch: :arm64
  depends_on macos: ${MACOS}

  app "${MAC_APP}"

  zap trash: [
    "~/.config/visor",
    "~/Library/Application Support/${NATIVE_BUNDLE_ID}",
    "~/Library/Caches/${NATIVE_BUNDLE_ID}",
    "~/Library/Preferences/${NATIVE_BUNDLE_ID}.plist",
  ]
end
`;
};

type TerminalSums = Record<TerminalPlatform, string>;

export const visorCliCask = ({ version, sha256 }: { version: string; sha256: TerminalSums }) => {
  requireRelease(version, Object.values(sha256));

  const installed = `#{HOMEBREW_PREFIX}/${HOMEBREW_TERMINAL.directory}`;

  return `cask "${HOMEBREW_TERMINAL.cask}" do
  arch arm: "arm64", intel: "x64"
  os macos: "macos", linux: "linux"

  version "${version}"
  sha256 arm:          "${sha256['macos-arm64']}",
         arm64_linux:  "${sha256['linux-arm64']}",
         x86_64_linux: "${sha256['linux-x64']}"

  on_macos do
    depends_on arch: :arm64
  end

  url "${GITHUB}/releases/download/v#{version}/${terminalPackageName('#{version}', 'macos-arm64').replace('macos-arm64', '#{os}-#{arch}')}"
  name "${APP_NAME} for the terminal"
  desc "Work with coding agents side by side, without the desktop app"
  homepage "${SITE_ORIGIN}/"

  ${LIVECHECK}

  artifact "${TERMINAL_PACKAGE.directory}", target: "${installed}"
  binary "${installed}/${TERMINAL_PACKAGE.visor}"

  zap trash: "~/.config/visor"

  caveats <<~EOS
    After an upgrade, move a running Visor to the new version with:
      visor durable start
  EOS
end
`;
};

export const releaseSha256 = (version: string, file: string) => {
  const name = `${file}.sha256`;

  const { exitCode, stdout, stderr } = Bun.spawnSync(
    [
      'gh',
      'release',
      'download',
      `v${version}`,
      '--repo',
      REPOSITORY,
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

  const digest = listedChecksum(stdout.toString(), file);

  if (!digest) throw new Error(`${name} in release v${version} has no checksum for ${file}.`);

  return digest;
};
