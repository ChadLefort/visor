// oxlint-disable-next-line visor/comments -- Hutch's config bundler cannot resolve workspace package aliases
import { APP_NAME, BUNDLE_ID } from '../../../../packages/shared/src/build/desktop-runtime';
import { releaseDownload } from '../../../../packages/shared/src/site';
import type { ElectrobunConfig } from '../../.hutch/devkit/api/config/ElectrobunConfig';
import packageJson from '../../package.json';
import { ICON_FILE, NOTICES_FILE, OUTPUT } from './package/layout';
import { LINUX_BUILD_FILE } from './wsl/linux-build';

export default {
  app: { name: APP_NAME, identifier: BUNDLE_ID, version: packageJson.version },
  build: {
    mainProcess: 'bun',
    bun: { entrypoint: 'main.ts' },
    copy: {
      [`${OUTPUT.stage}/${LINUX_BUILD_FILE}`]: LINUX_BUILD_FILE,
      [`${OUTPUT.stage}/${ICON_FILE}`]: ICON_FILE,
      [`package/licenses/${NOTICES_FILE}`]: `licenses/${NOTICES_FILE}`,
    },
    buildFolder: OUTPUT.app,
    artifactFolder: OUTPUT.artifacts,
    win: {
      defaultRenderer: 'native',
      bundleCEF: false,
      bundleWGPU: false,
      icon: `${OUTPUT.stage}/${ICON_FILE}`,
    },
  },
  release: { baseUrl: releaseDownload(packageJson.version), generatePatch: false },
  runtime: { exitOnLastWindowClosed: false },
  scripts: { postBuild: './package/post-build.ts' },
} satisfies ElectrobunConfig;
