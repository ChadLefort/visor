import type { Storage } from '@earendil-works/pi-durable';
import type { ExecutionEnv } from '@earendil-works/pi-durable/env';
import type { TurnParts } from '@visor/antigravity/turn-tool';
import type { VoiceId } from '@visor/shared/speech';

import type { OwnerPrincipal } from '~/server/auth/principal';
import type { DesktopBrowsers } from '~/server/browser/desktop';
import type { DevServer } from '~/server/browser/dev-servers';
import type { CliCapabilitiesReader } from '~/server/cli/capabilities';
import type { CliInUse } from '~/server/cli/executable';
import type { LanguageServer } from '~/server/code/lsp/sessions';
import type { CodeFinderOptions } from '~/server/code/search/finders';
import type { SecretRows } from '~/server/database/secret-rows';
import type { DeployJson } from '~/server/deploy/deploy';
import type { Devices } from '~/server/devices/service';
import type { DiscordGateway } from '~/server/discord/gateway';
import type { FrameLan } from '~/server/frame/pairing';
import type { AvatarDependencies } from '~/server/git/avatars';
import type { GhCommand } from '~/server/github/commands';
import type { GithubFetch } from '~/server/github/rest';
import type { GwsRunner } from '~/server/google/gws';
import type { LanAddress } from '~/server/home-assistant/service';
import type { TicketCiDependencies } from '~/server/integrations/ticket-ci';
import type { JiraReader } from '~/server/jira/jira';
import type { JiraRest } from '~/server/jira/panel';
import type { LinkedProfile } from '~/server/link/application-link';
import type { BackendRestart } from '~/server/local-backend/restart';
import type { McpClientRows } from '~/server/mcp/client-rows';
import type { ApplicationModelsOptions } from '~/server/models/model-runtime';
import type { CloneRepository } from '~/server/orchestration/clone';
import type { RepositoryProvider } from '~/server/repositories/repositories';
import type { Config } from '~/server/runtime/config';
import type { SettingsRepository } from '~/server/settings/repository';
import type { SetupOptions } from '~/server/setup/setup';
import type { Security } from '~/server/sharing/keychain';
import type { SharingControl } from '~/server/sharing/listener';
import type { MdnsTools } from '~/server/sharing/mdns';
import type { SiteHost } from '~/server/sites/mirror';
import type { Speech } from '~/server/speech/speech';
import type { Terminals } from '~/server/terminals/sessions';
import type { ManagedCli } from '~/server/workspaces/managed-cli';

export type ApplicationOptions = {
  config: Config;
  settings: SettingsRepository;
  secrets: SecretRows;
  gitAvatars?: Partial<Pick<AvatarDependencies, 'rows' | 'loadImage' | 'secret'>>;
  mcpClients?: McpClientRows;
  storage?: Storage;
  modelOptions?: ApplicationModelsOptions;
  /** Pi's models load once this settles, or when first asked for; without it, at once. */
  modelsAfter?: Promise<unknown>;
  managedCli?: (sourceRepo: string) => ManagedCli;
  signal?: AbortSignal;
  workspaceExecutable?: string;
  runPollMs?: number;
  moveWaitMs?: number;
  cloneRepository?: CloneRepository;
  transferFolder?: string;
  turnParts?: TurnParts;
  cliCapabilities?: CliCapabilitiesReader;
  cliInUse?: () => Promise<CliInUse>;
  repositoryProvider?: RepositoryProvider;
  owner?: OwnerPrincipal;
  piForkRoot?: string;
  jiraReader?: JiraReader;
  readJiraSite?: (signal?: AbortSignal) => Promise<string | undefined>;
  desktopBrowsers?: DesktopBrowsers;
  home?: string;
  /** The one folder that chats, projects and pictures by path may be in; anywhere by default. */
  confineTo?: string;
  codeFinders?: CodeFinderOptions;
  ciRun?: TicketCiDependencies['run'];
  integrationCommands?: {
    gh?: GhCommand;
    jiraRest?: JiraRest;
    github?: GithubFetch;
    deploy?: DeployJson;
  };
  now?: () => number;
  linkedProfile?: LinkedProfile;
  backendRestart?: BackendRestart;
  discordGateway?: (token: string) => DiscordGateway;
  homeAssistantFetch?: typeof fetch;
  immichFetch?: typeof fetch;
  beszelFetch?: typeof fetch;
  googleFetch?: typeof fetch;
  gws?: GwsRunner;
  lanAddress?: () => LanAddress | undefined;
  frameLan?: () => FrameLan | undefined;
  sharing?: SharingControl;
  mdnsTools?: MdnsTools;
  speech?: (chosenVoice: () => Promise<VoiceId>) => Speech;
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
  devices?: Devices;
  devServers?: (signal: AbortSignal) => Promise<DevServer[]>;
  trash?: (paths: readonly string[]) => Promise<void>;
  siteHost?: () => SiteHost | undefined;
  /** Stateless APNs relay URL for iPhone push notifications; empty disables the relay. */
  apnsRelayUrl?: string;
};
