import type { Context } from '@earendil-works/chord/context';
import { ok } from '@earendil-works/pi-durable/env';
import type {
  ExecutionError,
  Result,
  ShellExecOptions,
  ShellExecResult,
} from '@earendil-works/pi-durable/env';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';
import { RequestError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings/settings';
import type { Vm } from '@visor/shared/vms/vm-protocol';

import { createDesktopBrowsers, DESKTOP_ENDPOINT } from '~/server/browser/desktop';
import type { BrowserSuggestions } from '~/server/browser/suggestions';
import { profilePaths } from '~/server/database/profile-paths';
import type { DiscordGateway } from '~/server/discord/gateway';
import type { HomeAssistantLive } from '~/server/home-assistant/live';
import { EMPTY_REGISTRY } from '~/server/home-assistant/registry';
import { chatShell } from '~/server/processes/environment';
import { AWAY } from '~/server/push/desk';
import type { ApplicationOptions } from '~/server/runtime/options';
import type { SettingsRepository } from '~/server/settings/repository';
import { createSpeech } from '~/server/speech/speech';
import { folderLabel } from '~/server/terminals/sessions';
import type { Terminals } from '~/server/terminals/sessions';

import { createPlayedTerminal, PLAYED_FOLDER } from './played-terminal';
import { TERMINAL_SESSION } from './terminal-session';
import { createDemoVms } from './vms';

const SEALED_SCREEN = `This demo starts no shell, so nothing typed here runs.\r\n\r\n${TERMINAL_SESSION}`;

const SEALED_COMMAND = 'This demo runs no commands on this Mac.';

const ELSEWHERE = 'This demo reaches no server but its own fixtures.';

type Listener = Parameters<Terminals['subscribe']>[1];

/** The ticket's worktree a played terminal opens in, once there is one. */
type PlayedWorktree = () => { folder: string; branch: string } | undefined;

type SealedSession = {
  cwd: string;
  label: string;
  listeners: Set<Listener>;
  screen: string;
  played?: ReturnType<typeof createPlayedTerminal>;
};

const startSession = (home: string, asked: string, playedWorktree?: PlayedWorktree) => {
  const worktree = playedWorktree?.();
  const cwd = worktree?.folder ?? asked;

  const session: SealedSession = {
    cwd,
    label: folderLabel(cwd, home),
    listeners: new Set(),
    screen: SEALED_SCREEN,
  };

  if (!playedWorktree) return session;

  if (!worktree) session.label = PLAYED_FOLDER;

  session.screen = '';
  session.played = createPlayedTerminal(
    (text) => {
      session.screen += text;

      for (const listener of session.listeners) listener.data(text);
    },
    { branch: worktree?.branch },
  );
  session.played.start();

  return session;
};

const createSealedTerminals = (home: string, playedWorktree?: PlayedWorktree): Terminals => {
  const sessions = new Map<string, SealedSession>();

  const close = (id: string) => {
    const session = sessions.get(id);

    if (!session) return;

    sessions.delete(id);

    for (const listener of session.listeners) listener.exit();
  };

  return {
    open: (id, cwd) => {
      const session = sessions.get(id) ?? startSession(home, cwd, playedWorktree);

      sessions.set(id, session);

      return session.played ? session.label : session.cwd;
    },
    subscribe: (id, listener) => {
      const session = sessions.get(id);

      if (!session) {
        listener.exit();

        return () => {};
      }

      listener.data(session.screen);
      listener.foreground?.({
        program: 'zsh',
        folder: session.cwd,
        label: session.label,
        busy: false,
      });
      session.listeners.add(listener);

      return () => session.listeners.delete(listener);
    },
    close,
    foreground: async () => undefined,
    working: async () => false,
    watchHarnesses: () => () => {},
    folder: (id) => sessions.get(id)?.cwd,
    shells: () =>
      [...sessions].map(([id, session]) => ({
        id,
        watched: session.listeners.size > 0,
        unwatchedSince: 0,
        busy: false,
      })),
    replay: (id) => sessions.get(id)?.screen ?? '',
    write: (id, data) => sessions.get(id)?.played?.type(data),
    resize: () => {},
    closeAll: () => {
      for (const id of sessions.keys()) close(id);
    },
  };
};

export type PlayCommand = (
  command: string,
  signal?: AbortSignal,
) =>
  | { output: string | Promise<string> | ReadableStream<string>; done?: Promise<unknown> }
  | undefined;

const stopped = (signal: AbortSignal | undefined) =>
  new Promise<void>((resolve) => {
    signal?.addEventListener('abort', () => resolve(), { once: true });
  });

const playedShell = (
  shell: NodeExecutionEnv,
  play: PlayCommand = () => undefined,
): NodeExecutionEnv => {
  const exec = shell.exec.bind(shell);

  shell.exec = async (command, options, context) => {
    const text = typeof command === 'string' ? command : command.join(' ');
    const played = play(text, context.abortSignal);

    if (!played) return exec(command, options, context);

    const output = await played.output;
    const parts = typeof output === 'string' ? [output] : output;

    for await (const part of parts) options?.onOutput?.(part, context, { stream: 'stdout' });

    await Promise.race([played.done, stopped(context.abortSignal)]);

    return ok({ exitCode: 0 });
  };

  return shell;
};

export const playedChatShell = (play: PlayCommand) => (cwd: string) =>
  playedShell(chatShell(cwd), play);

/**
 * A chat's files as they are, and commands that never start. Each says so and succeeds, since the
 * demo's scripted work goes on only past a passing command.
 */
class SealedShell extends NodeExecutionEnv {
  override async exec(
    _command: string | readonly string[],
    options: ShellExecOptions | undefined,
    context: Context,
  ): Promise<Result<ShellExecResult, ExecutionError>> {
    options?.onOutput?.(`${SEALED_COMMAND}\n`, context, { stream: 'stdout' });

    return ok({ exitCode: 0 });
  }
}

const elsewhere = () => Promise.reject(new Error(ELSEWHERE));

const sealedDiscord: DiscordGateway = {
  start: elsewhere,
  owner: elsewhere,
  send: elsewhere,
  sendVoice: elsewhere,
  reply: elsewhere,
  typing: elsewhere,
  react: elsewhere,
  openThread: elsewhere,
  isDm: elsewhere,
  openDm: elsewhere,
  close: async () => {},
};

const sealedHomeLive: HomeAssistantLive = {
  entities: () => new Map(),
  areas: () => new Map(),
  area: () => undefined,
  areaIcon: () => undefined,
  temperatureUnit: () => undefined,
  registry: () => EMPTY_REGISTRY,
  connected: () => false,
  command: elsewhere,
  attach: () => () => {},
  onChange: () => () => {},
  retain: () => () => {},
  ready: async () => {},
  reload: () => {},
  close: () => {},
};

const SEALED_SUGGESTIONS = [
  'chat gpt',
  'canva',
  'copilot',
  'cbs sports',
  'calculator',
  'calendar',
  'swiftui popover',
  'swiftui macos',
  'apple developer',
  'visor docs',
] as const;

const sealedBrowserSuggestions: BrowserSuggestions = async (rawQuery) => {
  const query = rawQuery.trim().toLowerCase();

  return {
    suggestions: query
      ? SEALED_SUGGESTIONS.filter((item) => item.startsWith(query) || item.includes(query)).slice(
          0,
          6,
        )
      : [],
  };
};

export const sealedOverrides = ({
  root,
  home,
  database,
  playedWorktree,
  playCommand,
  madeVms,
}: {
  root: string;
  home: string;
  database: string;
  playedWorktree?: PlayedWorktree;
  playCommand?: PlayCommand;
  madeVms?: Vm[];
}): Partial<ApplicationOptions> => ({
  terminals: createSealedTerminals(home, playedWorktree),
  chatShell: (cwd) => playedShell(new SealedShell({ cwd }), playCommand),
  confineTo: home,
  codeFinders: {
    tools: { lint: async () => [], format: async (_directory, _path, text) => text },
    trashHome: root,
  },
  languageServer: async () => undefined,
  keychain: async () => false,
  desk: async () => AWAY,
  bitwarden: '',
  councilInstall: async () => true,
  speech: (choices) =>
    createSpeech({ folder: profilePaths(database).voice, ...choices, tools: {} }),
  discordGateway: () => sealedDiscord,
  homeAssistantLive: sealedHomeLive,
  apnsRelayUrl: '',
  desktopBrowsers: createDesktopBrowsers(DESKTOP_ENDPOINT, { admit: async () => false }),
  browserSuggestions: sealedBrowserSuggestions,
  vms: createDemoVms(home, madeVms),
});

const HELD = [
  'jiraProjects',
  'skillsRoot',
  'cloneFolder',
  'agentsRoot',
  'chromeEndpoint',
  'instances',
] as const satisfies readonly (keyof SettingsValues)[];

export const sealedSettings = (settings: SettingsRepository): SettingsRepository => ({
  ...settings,
  update: async (input) => {
    const current = (await settings.read()).settings;
    const next = input.settings;

    if (HELD.some((key) => !Bun.deepEquals(next[key], current[key], true))) {
      throw new RequestError(
        'invalid-request',
        "This demo keeps its own directories, browser and instances, so those settings don't change.",
      );
    }

    return settings.update(input);
  },
});
