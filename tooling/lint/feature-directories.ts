import { git, ROOT } from '../repo';

const KIND_DIRECTORIES = new Set([
  'utils',
  'util',
  'helpers',
  'types',
  'constants',
  'common',
  'misc',
]);

const GUARDED_TREES = /^(apps|packages|tooling)\//;

const SOURCE_ROOT = /^(apps|packages)\/[^/]+\/src$/;

const ROOT_FILES: Record<string, readonly string[]> = {
  'apps/app/src': [
    'dev-demo.ts',
    'dev-server.test.ts',
    'dev-server.ts',
    'dev.ts',
    'router.tsx',
    'server.ts',
    'test-setup.ts',
  ],
  'apps/browser-extension/src': [
    'env.d.ts',
    'log.ts',
    'origins.ts',
    'popup-protocol.test.ts',
    'popup-protocol.ts',
    'popup.tsx',
    'protocol.ts',
    'worker.test.ts',
    'worker.ts',
  ],
  'apps/cli/src': [
    'config.loader.test.ts',
    'config.ts',
    'definition.keys.test.ts',
    'definition.ts',
    'index.durable.test.ts',
    'index.ts',
    'index.usage.test.ts',
    'markdown.d.ts',
  ],
  'apps/frame/src': [
    'App.tsx',
    'frame.browser.ts',
    'lazy.ts',
    'main.tsx',
    'performance.browser.ts',
    'stage.browser.ts',
    'stage.test.ts',
    'stage.ts',
    'useModule.ts',
  ],
  'apps/push-relay/src': [
    'app-attest.fixture.ts',
    'app-attest.fixtures.json',
    'app-attest.test.ts',
    'app-attest.ts',
    'credentials.ts',
    'index.test.ts',
    'index.ts',
  ],
  'apps/site/src': [
    'browser-setup.ts',
    'content.config.ts',
    'links.ts',
    'mascot-look.test.ts',
    'mascot-look.ts',
    'site.browser.ts',
    'site.css',
  ],
  'packages/antigravity/src': [
    'agy-usage.fixture.ts',
    'fake-agent.fixture.ts',
    'fake-turn.fixture.ts',
    'live.test.ts',
    'live.ts',
    'provider.test.ts',
    'provider.ts',
    'quota.test.ts',
    'quota.ts',
    'relay.test.ts',
    'relay.ts',
    'turn-tool.test.ts',
    'turn-tool.ts',
    'turn.test.ts',
    'turn.ts',
    'usage.test.ts',
    'usage.ts',
  ],
  'packages/brand/src': [
    'image.node.test.ts',
    'image.node.ts',
    'intro.test.ts',
    'intro.ts',
    'mascot-mark.ts',
    'mascot.test.ts',
    'mascot.ts',
    'palette.ts',
    'reading.fixtures.json',
    'svg.ts',
    'wordmark.ts',
  ],
  'packages/cli-shared/src': [
    'command-test.fixture.ts',
    'env.fixture.ts',
    'error-message.ts',
    'json-file.test.ts',
    'json-file.ts',
    'query-client.ts',
    'result.ts',
    'timers.fixture.ts',
  ],
  'packages/editor/src': [
    'git-jump.ts',
    'host.tsx',
    'idle-reconnect.test.ts',
    'idle-reconnect.ts',
    'layout.ts',
    'queries.test.ts',
    'queries.ts',
    'tab-commands.ts',
    'while-visible.ts',
  ],
  'packages/shared/src': [
    'background.ts',
    'bounded-body.ts',
    'bytes.test.ts',
    'bytes.ts',
    'devices.ts',
    'fs-errors.ts',
    'links.ts',
    'network.test.ts',
    'network.ts',
    'object-keys.ts',
    'responses.ts',
    'search.ts',
    'secret-text.ts',
    'setup.ts',
    'shown-text.ts',
    'site.ts',
    'types.test.ts',
    'types.ts',
    'wire.test.ts',
    'wire.ts',
  ],
  'packages/testing/src': [
    'eventually.fixture.ts',
    'memory-storage.fixture.ts',
    'render.fixture.test.tsx',
    'render.fixture.tsx',
  ],
  'packages/ui/src': [
    'api.test.ts',
    'api.ts',
    'display-time.ts',
    'preloadable.tsx',
    'search-params.test.ts',
    'search-params.ts',
  ],
  tooling: [
    'agent-commands.ts',
    'bunfig.toml',
    'checks-workflow.test.ts',
    'css-spacing.test.ts',
    'css-spacing.ts',
    'frame-icons.test.ts',
    'frame-icons.ts',
    'git-hooks.test.ts',
    'git-hooks.ts',
    'outside-visor-surface.test.ts',
    'release-cask.test.ts',
    'release-cask.ts',
    'release-secrets.test.ts',
    'release-secrets.ts',
    'release-workflow.test.ts',
    'repo.ts',
    'statement-spacing.test.ts',
    'statement-spacing.ts',
    'swift.ts',
  ],
  'apps/app/src/server': ['interval.fixture.ts', 'work-count.fixture.ts'],
  'apps/app/src/lib': [
    'compression.server.ts',
    'compression.test.ts',
    'nonce.server.test.ts',
    'nonce.server.ts',
    'ports.server.ts',
    'public-error.server.test.ts',
    'public-error.server.ts',
  ],
  'apps/ios/Visor': ['Info.plist', 'Visor.entitlements', 'VisorApp.swift'],
  'apps/ios/VisorKit/Sources/VisorKit': [
    'Colors.swift',
    'Contract.swift',
    'DeepLink.swift',
    'FilterOption.swift',
    'ServerRules.swift',
  ],
  'apps/ios/VisorKit/Tests/VisorKitTests': [
    'ContractTests.swift',
    'DeepLinkTests.swift',
    'DemoTicket.swift',
    'ReadingTests.swift',
    'SharedFixtures.swift',
    'SharedRulesTests.swift',
  ],
};

const LIST_PATH = 'tooling/lint/feature-directories.ts';

type DirectoryViolation =
  | { kind: 'root-file'; path: string }
  | { kind: 'stale-entry'; path: string }
  | { kind: 'kind-directory'; path: string };

const parentOf = (file: string) => file.slice(0, Math.max(0, file.lastIndexOf('/')));

const kindDirectoryOf = (file: string) => {
  const segments = file.split('/').slice(0, -1);
  const index = segments.findIndex((segment) => KIND_DIRECTORIES.has(segment.toLowerCase()));

  return index === -1 ? undefined : segments.slice(0, index + 1).join('/');
};

export const checkFeatureDirectories = (
  files: readonly string[],
  roots: Record<string, readonly string[]> = ROOT_FILES,
) => {
  const present = new Set(files);
  const violations: DirectoryViolation[] = [];
  const kindDirectories = new Set<string>();

  for (const file of files) {
    const root = parentOf(file);
    const allowed = roots[root] ?? (SOURCE_ROOT.test(root) ? [] : undefined);

    if (allowed && !allowed.includes(file.slice(root.length + 1))) {
      violations.push({ kind: 'root-file', path: file });
    }

    const kindDirectory = GUARDED_TREES.test(file) ? kindDirectoryOf(file) : undefined;

    if (kindDirectory) {
      kindDirectories.add(kindDirectory);
    }
  }

  for (const [root, names] of Object.entries(roots)) {
    for (const name of names) {
      if (!present.has(`${root}/${name}`)) {
        violations.push({ kind: 'stale-entry', path: `${root}/${name}` });
      }
    }
  }

  for (const path of kindDirectories) {
    violations.push({ kind: 'kind-directory', path });
  }

  return violations;
};

const listZ = (cwd: string, args: string[]) => {
  const output = git(cwd, ['ls-files', '-z', ...args]);

  if (output === undefined) {
    throw new Error(`git ls-files ${args.join(' ')} failed in ${cwd}`);
  }

  return output.split('\0').filter(Boolean);
};

export const treeFiles = (cwd: string) => {
  const deleted = new Set(listZ(cwd, ['--deleted']));

  return [...new Set(listZ(cwd, ['--cached', '--others', '--exclude-standard']))].filter(
    (file) => !deleted.has(file),
  );
};

const ADVICE: Record<DirectoryViolation['kind'], string[]> = {
  'root-file': [
    "Put each file in its feature's directory, or start one.",
    `Only a genuinely cross-feature or entry file belongs on ROOT_FILES in ${LIST_PATH}.`,
  ],
  'stale-entry': [`These are gone, so drop them from ROOT_FILES in ${LIST_PATH}.`],
  'kind-directory': [
    'Name directories for the feature they hold, not the kind of code (utils, helpers, types, ...).',
    "Move each file into its feature's directory.",
  ],
};

const HEADINGS: Record<DirectoryViolation['kind'], string> = {
  'root-file': 'Files sitting in a root sorted by feature:',
  'stale-entry': 'Allowed root files that no longer exist:',
  'kind-directory': 'Directories named for a kind of code instead of a feature:',
};

export const formatDirectoryViolations = (violations: readonly DirectoryViolation[]) =>
  (['root-file', 'stale-entry', 'kind-directory'] as const)
    .flatMap((kind) => {
      const paths = violations
        .filter((violation) => violation.kind === kind)
        .map(({ path }) => path);

      return paths.length === 0
        ? []
        : [
            HEADINGS[kind],
            ...paths.map((path) => `  ${path}`),
            ...ADVICE[kind].map((line) => `  ${line}`),
            '',
          ];
    })
    .join('\n');

export const runFeatureDirectoryLint = (cwd: string = ROOT) => {
  const violations = checkFeatureDirectories(treeFiles(cwd));

  if (violations.length === 0) {
    return 0;
  }

  console.error(formatDirectoryViolations(violations));

  return 1;
};
