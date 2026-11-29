import { type Storage } from '@earendil-works/pi-durable';
import type { ExecutionEnv } from '@earendil-works/pi-durable/env';
import type { TurnParts } from '@visor/antigravity/turn-tool';
import type { VoiceId } from '@visor/shared/speech';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { type DesktopBrowsers } from '~/server/browser/desktop';
import type { DevServer } from '~/server/browser/dev-servers';
import { type CliCapabilitiesReader } from '~/server/cli/capabilities';
import { type CliInUse } from '~/server/cli/executable';
import type { LanguageServer } from '~/server/code/lsp/sessions';
import { type CodeFinderOptions } from '~/server/code/search/finders';
import { type SecretRows } from '~/server/database/secret-rows';
import { type DeployJson } from '~/server/deploy/deploy';
import { type Devices } from '~/server/devices/service';
import type { DiscordGateway } from '~/server/discord/gateway';
import { type FrameLan } from '~/server/frame/pairing';
import type { AvatarDependencies } from '~/server/git/avatars';
import { type GhCommand } from '~/server/github/commands';
import { type GithubFetch } from '~/server/github/rest';
import { type GwsRunner } from '~/server/google/gws';
import { type LanAddress } from '~/server/home-assistant/service';
import { type TicketCiDependencies } from '~/server/integrations/ticket-ci';
import { type JiraReader } from '~/server/jira/jira';
import { type JiraRest } from '~/server/jira/panel';
import { type LinkedProfile } from '~/server/link/application-link';
import type { BackendRestart } from '~/server/local-backend/restart';
import type { McpClientRows } from '~/server/mcp/client-rows';
import type { ApplicationModelsOptions } from '~/server/models/model-runtime';
import type { CloneRepository } from '~/server/orchestration/clone';
import { type RepositoryProvider } from '~/server/repositories/repositories';
import type { Config } from '~/server/runtime/config';
import { type SettingsRepository } from '~/server/settings/repository';
import { type SetupOptions } from '~/server/setup/setup';
import type { Security } from '~/server/sharing/keychain';
import { type SharingControl } from '~/server/sharing/listener';
import { type MdnsTools } from '~/server/sharing/mdns';
import type { SiteHost } from '~/server/sites/mirror';
import { type Speech } from '~/server/speech/speech';
import type { Terminals } from '~/server/terminals/sessions';
import type { ManagedCli } from '~/server/workspaces/managed-cli';

/** Everything Visor opens with: the profile's stores and, for tests and the demo, stand-ins. */
export type ApplicationOptions = {
  config: Config;
  /** The profile's settings and model favorites. */
  settings: SettingsRepository;
  /** Where connectors keep their tokens. */
  secrets: SecretRows;
  gitAvatars?: Partial<Pick<AvatarDependencies, 'rows' | 'loadImage' | 'secret'>>;
  /** The MCP clients the owner let in; without it, ones that last as long as the process. */
  mcpClients?: McpClientRows;
  /** The Harness's storage; without it, the profile's own. */
  storage?: Storage;
  modelOptions?: ApplicationModelsOptions;
  /** Pi's models load once this settles, or when first asked for; without it, at once. */
  modelsAfter?: Promise<unknown>;
  /** Managed worktrees' CLI; the demo swaps in git-only worktrees. */
  managedCli?: (sourceRepo: string) => ManagedCli;
  /** Abandons startup before it opens anything. */
  signal?: AbortSignal;
  /** A stand-in for Visor's own CLI in tests. */
  workspaceExecutable?: string;
  /** How long a split's run watchers wait between looks; tests shorten it. */
  runPollMs?: number;
  /** How long a move waits on an instance that doesn't answer at all; tests shorten it. */
  moveWaitMs?: number;
  /** Clones a repository for a run another instance starts here; tests clone locally instead. */
  cloneRepository?: CloneRepository;
  /** Where a run's branch is written while it travels between instances; tests use their own. */
  transferFolder?: string;
  /** What an Antigravity turn runs on; tests pass a stand-in for Google's server. */
  turnParts?: TurnParts;
  /** What Visor's CLI offers; tests and the demo pass a fixture instead of asking it. */
  cliCapabilities?: CliCapabilitiesReader;
  /** Which visor Visor runs; tests and the demo pass a fixture instead of looking. */
  cliInUse?: () => Promise<CliInUse>;
  /** Which provider Visor's CLI picks for a repository; tests and the demo pass a fixture. */
  repositoryProvider?: RepositoryProvider;
  owner?: OwnerPrincipal;
  piForkRoot?: string;
  jiraReader?: JiraReader;
  readJiraSite?: (signal?: AbortSignal) => Promise<string | undefined>;
  desktopBrowsers?: DesktopBrowsers;
  /** The owner's home, which the folder rules read; the account's by default. Tests pass their own. */
  home?: string;
  /** The one folder that chats, projects and pictures by path may be in; anywhere by default. */
  confineTo?: string;
  /** FFF's indexes; tests pass ones whose watchers they control. */
  codeFinders?: CodeFinderOptions;
  // Runs git and gh for CI views; the demo swaps in fixture output.
  ciRun?: TicketCiDependencies['run'];
  /** GitHub commands/REST, Jira REST and visor's deploy-json behind those views; the demo swaps in fixtures. */
  integrationCommands?: {
    gh?: GhCommand;
    jiraRest?: JiraRest;
    github?: GithubFetch;
    deploy?: DeployJson;
  };
  /** The Harness clock; tests move it so a cron comes due without waiting. */
  now?: () => number;
  /** The owner's name, photo and password, which linked instances share. */
  linkedProfile?: LinkedProfile;
  backendRestart?: BackendRestart;
  /** Connects a bot token to Discord; tests pass a fake. */
  discordGateway?: (token: string) => DiscordGateway;
  /** Reaches Home Assistant; tests pass a fake. */
  homeAssistantFetch?: typeof fetch;
  /** Reaches Immich; tests pass a fake. */
  immichFetch?: typeof fetch;
  /** Reaches Beszel; tests and the demo pass a fake. */
  beszelFetch?: typeof fetch;
  /** Reaches Google's sign-in; the demo passes a fake. */
  googleFetch?: typeof fetch;
  /** Runs gws as the agent's Google account; tests and the demo pass a fake. */
  gws?: GwsRunner;
  /** Where Home Assistant reaches Visor while LAN sharing is on. */
  lanAddress?: () => LanAddress | undefined;
  /** Where a wall frame reaches Visor by IP while LAN sharing is on. */
  frameLan?: () => FrameLan | undefined;
  sharing?: SharingControl;
  mdnsTools?: MdnsTools;
  /** Whisper and Piper, speaking in the owner's chosen voice; tests pass one with fake tools. */
  speech?: (chosenVoice: () => Promise<VoiceId>) => Speech;
  /** Model sign-in and the tool check; the demo and tests pass fixtures. */
  setup?: SetupOptions;
  /** The shells behind terminals; without it, login shells on this machine. */
  terminals?: Terminals;
  /** Where a chat's commands run, the agent's and the owner's; without it, a shell on this machine. */
  chatShell?: (cwd: string) => ExecutionEnv;
  /** Finds the editor's language server for a language; without it, the one installed here. */
  languageServer?: (language: string) => Promise<LanguageServer | undefined>;
  /** Runs macOS `security` for LAN sharing's certificates; without it, the real one. */
  keychain?: Security;
  /** The Bitwarden CLI, or '' for none; without it, the `bw` on PATH. */
  bitwarden?: string;
  /** Installs a council worker's dependencies, saying whether that worked; without it, its lockfile's installer. */
  councilInstall?: (worktree: string, signal?: AbortSignal) => Promise<boolean>;
  /** Simulators and emulators; tests pass one with fixture tools. */
  devices?: Devices;
  devServers?: (signal: AbortSignal) => Promise<DevServer[]>;
  trash?: (paths: readonly string[]) => Promise<void>;
  siteHost?: () => SiteHost | undefined;
  /** Stateless APNs relay URL for iPhone push notifications; empty disables the relay. */
  apnsRelayUrl?: string;
};
