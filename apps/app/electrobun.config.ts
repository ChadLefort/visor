import { resolve } from 'node:path';

// Hutch's config bundler cannot resolve workspace package aliases.
import {
  APP_NAME,
  BUNDLE_ID,
  DESKTOP_DEBUG_PORT,
} from '../../packages/shared/src/build/desktop-runtime';
import type { ElectrobunConfig } from './.hutch/devkit/api/config/ElectrobunConfig';
import { ARTIFACTS, BUILD, STAGED } from './desktop/stage-layout';
import { runtimePackages, STAGE_RESOURCES } from './desktop/stage-manifest';
import packageJson from './package.json';

// The inline browser pane is driven over CDP on loopback, like a configured Chrome.
const CHROMIUM_FLAGS = {
  'remote-debugging-address': '127.0.0.1',
  'remote-debugging-port': String(DESKTOP_DEBUG_PORT),
  'no-first-run': true,
  'no-default-browser-check': true,
  // CEF has no permission prompt, so this lets voice messages use the microphone.
  'enable-media-stream': true,
};

export default {
  app: { name: APP_NAME, identifier: BUNDLE_ID, version: packageJson.version },
  build: {
    mainProcess: 'bun',
    bun: {
      entrypoint: 'desktop/main.ts',
      external: (await runtimePackages(resolve(import.meta.dir, '../..'))).flatMap((name) => [
        name,
        `${name}/*`,
      ]),
    },
    copy: STAGE_RESOURCES,
    buildFolder: BUILD,
    artifactFolder: ARTIFACTS,
    mac: {
      defaultRenderer: 'native',
      bundleCEF: true,
      chromiumFlags: CHROMIUM_FLAGS,
      bundleWGPU: false,
      codesign: false,
      notarize: false,
      createDmg: false,
      icons: STAGED.macIcons,
    },
    // Like macOS: the system webview (WebKitGTK) draws the app, and CEF the inline browser pane.
    linux: {
      defaultRenderer: 'native',
      bundleCEF: true,
      chromiumFlags: CHROMIUM_FLAGS,
      bundleWGPU: false,
      icon: STAGED.linuxIcon,
    },
  },
  runtime: { exitOnLastWindowClosed: false },
  scripts: { postBuild: './desktop/post-build.ts' },
} satisfies ElectrobunConfig;
