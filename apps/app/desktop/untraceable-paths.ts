import type { RESOURCE_PACKAGES } from '../src/build/server-externals';

type Untraceable = {
  scripts?: string[];
  imports?: string[];
  files?: string[];
  unopened?: string[];
};

const AI = '@earendil-works/pi-ai/dist';
const AGENT = '@earendil-works/pi-coding-agent';
const HUB = 'expo-device-hub';

const OAUTH_FLOWS = [
  'anthropic',
  'openai-codex',
  'openai-chatgpt',
  'github-copilot',
  'openrouter',
  'kimi-coding',
  'meta',
  'xai',
  'radius',
];

// oxlint-disable-next-line visor/comments -- staging needs files import tracing misses
// What staging bundles or copies from each resource package beyond what its imports trace to.
export const UNTRACEABLE: Partial<Record<(typeof RESOURCE_PACKAGES)[number], Untraceable>> = {
  '@earendil-works/pi-ai': {
    // Imported by a computed path so that bundlers stop there.
    imports: [
      ...OAUTH_FLOWS.map((flow) => `${AI}/auth/oauth/${flow}.js`),
      `${AI}/api/bedrock-converse-stream.js`,
    ],
  },
  '@earendil-works/pi-codemode': {
    // Found with createRequire().resolve, which the tracer doesn't follow.
    files: ['quickjs-wasi/{package.json,quickjs.wasm}'],
  },
  '@earendil-works/pi-coding-agent': {
    // Its extension loader hands this to extensions by path, for their pi-ai imports.
    imports: [`${AGENT}/dist/core/extensions/pi-ai-extension-view.js`],
    // oxlint-disable-next-line visor/comments -- pi-coding-agent tells its model to read these files
    // Its model reads its README, docs, examples and changelog, though not the docs' pictures; it
    // finds those, its themes and its export page from its package directory.
    files: [
      `${AGENT}/{README.md,CHANGELOG.md}`,
      `${AGENT}/docs/**/*.{md,json}`,
      `${AGENT}/examples/**`,
      `${AGENT}/dist/modes/interactive/theme/*.json`,
      `${AGENT}/dist/modes/interactive/assets/**`,
      `${AGENT}/dist/core/export-html/template.*`,
      `${AGENT}/dist/core/export-html/vendor/**`,
    ],
  },
  '@earendil-works/pi-durable': {
    // oxlint-disable-next-line visor/comments -- pi-durable finds pi-images.wasm with createRequire().resolve, which the tracer doesn't follow
    files: ['@earendil-works/pi-images/{package.json,pi-images.wasm}'],
  },
  'expo-device-hub': {
    // Visor starts the hub by path.
    scripts: [`${HUB}/dist/server/cli.mjs`],
    // oxlint-disable-next-line visor/comments -- serve-sim starts its helpers by paths it computes
    // The simulator server starts its helpers by computed paths.
    files: [`${HUB}/vendor/serve-sim/dist/{bin,simax}/**`],
    // oxlint-disable-next-line visor/comments -- expo-device-hub ships 17 MB of phone models with its own web pages
    // The hub's own web pages, which Visor never opens: it draws the devices itself.
    unopened: [`${HUB}/dist/client/**`, `${HUB}/vendor/serve-emu/dist/ui/**`],
  },
};
