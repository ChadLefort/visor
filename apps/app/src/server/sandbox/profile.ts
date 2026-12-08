import { delimiter, dirname, join } from 'node:path';

import { getAgentDir } from '@earendil-works/pi-coding-agent';
import { isLoopbackHost } from '@visor/shared/network';

import { DESKTOP_ENDPOINT } from '~/server/browser/desktop';
import { namedCli } from '~/server/cli/executable';
import { profilePaths } from '~/server/database/profile-paths';
import { rexSocket } from '~/server/rex/socket';
import type { Config } from '~/server/runtime/config';
import { homeDirectory } from '~/server/runtime/home';
import { sandboxRules } from '~/server/sandbox/rules';
import type { SandboxRule } from '~/server/sandbox/rules';
import { CONFIG_FILE } from '~/server/settings/machine-settings';
import { searchPath } from '~/server/setup/search-path';

// The visor VISOR_CLI_PATH names runs outside the sandbox with the backend's environment, so like
// the owner's scripts it opens only to read; a link protects its target too.
export const visorCliRules = (named?: string): SandboxRule[] =>
  named ? [{ path: named, access: 'read' }] : [];

// oxlint-disable-next-line visor/comments
// A config.json stowed from a dotfiles repo can sit where a chat writes, and it sets what chats get.
const stowedConfigRules = (profile: string): SandboxRule[] => [
  { path: join(profile, CONFIG_FILE), access: 'read' },
];

// What the sandbox hides from a sandboxed conversation: the app's profile, beside the database,
// and other agents' secrets, wherever their own variables put them. The owner's visor comes first,
// like the other read-only rules, so that wherever it is, what's hidden stays so.
export const profileRules = (
  config: Pick<Config, 'database'>,
  env: NodeJS.ProcessEnv = process.env,
) => {
  const rex = rexSocket(env, homeDirectory());

  return [
    ...visorCliRules(namedCli(env)),
    ...stowedConfigRules(profilePaths(config.database).root),
    ...sandboxRules({
      profile: profilePaths(config.database).root,
      home: homeDirectory(),
      platform: process.platform,
      agentDir: getAgentDir(),
      ...(env.CODEX_HOME ? { codexHome: env.CODEX_HOME } : {}),
      ...(env.CLAUDE_CONFIG_DIR ? { claudeConfigDir: env.CLAUDE_CONFIG_DIR } : {}),
      ...(env.BITWARDENCLI_APPDATA_DIR ? { bitwardenData: env.BITWARDENCLI_APPDATA_DIR } : {}),
      ...(env.XDG_CONFIG_HOME ? { configHome: env.XDG_CONFIG_HOME } : {}),
      ...(env.ZDOTDIR ? { shellFolder: env.ZDOTDIR } : {}),
      ...(env.SSH_AUTH_SOCK ? { agentSocket: env.SSH_AUTH_SOCK } : {}),
      ...(env.XDG_RUNTIME_DIR ? { runtimeFolder: env.XDG_RUNTIME_DIR } : {}),
      ...(rex ? { rexDirectory: dirname(rex) } : {}),
      searchDirectories: searchPath(env.PATH).split(delimiter),
    }),
  ];
};

const address = (endpoint: string) => {
  const url = URL.parse(endpoint);

  if (!url?.port) return [];

  return [`${isLoopbackHost(url.hostname) ? 'localhost' : '*'}:${url.port}`];
};

/**
 * The addresses a sandboxed command is kept from. The DevTools of the desktop app's browser pane
 * and of a configured Chrome ask nobody who is calling, and whoever reaches one drives that
 * browser. Visor's own port asks for a sign-in or a token, and a sandboxed command has no business
 * trying either, at this machine's loopback or its LAN address.
 */
export const blockedAddresses = (config: Pick<Config, 'chromeEndpoint' | 'port'>) => [
  ...new Set([
    ...address(DESKTOP_ENDPOINT),
    ...(config.chromeEndpoint ? address(config.chromeEndpoint) : []),
    `*:${config.port}`,
  ]),
];
