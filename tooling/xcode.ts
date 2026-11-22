// What the iPhone app's tooling shares: where its Swift lives, and Xcode's own toolchain.
import { existsSync } from 'node:fs';

export const IOS = 'apps/ios';

// The terminal's package links libghostty-vt, which `bun run ios:ghostty` builds and git ignores.
export const GHOSTTY_PACKAGE = `${IOS}/GhosttyVT`;

export const IOS_SWIFT_FOLDERS = [
  `${IOS}/Visor`,
  `${IOS}/VisorWidgets`,
  `${IOS}/VisorShare`,
  `${IOS}/VisorUITests`,
  `${IOS}/Shared`,
  `${IOS}/VisorKit`,
  GHOSTTY_PACKAGE,
];

// xcode-select often points at the Command Line Tools, which have no swift-format or iOS SDKs.
const XCODE = '/Applications/Xcode.app/Contents/Developer';

/** This process's environment, with DEVELOPER_DIR at Xcode unless the caller chose one. */
export const xcodeEnv = () => ({
  ...process.env,
  ...(!process.env.DEVELOPER_DIR && existsSync(XCODE) ? { DEVELOPER_DIR: XCODE } : {}),
});
