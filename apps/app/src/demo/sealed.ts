import type { Context } from '@earendil-works/chord/context';
import {
  type ExecutionError,
  ok,
  type Result,
  type ShellExecOptions,
  type ShellExecResult,
} from '@earendil-works/pi-durable/env';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';
import { WorkflowControlError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings';

import { createDesktopBrowsers, DESKTOP_ENDPOINT } from '~/server/browser/desktop';
import { profilePaths } from '~/server/database/profile-paths';
import type { DiscordGateway } from '~/server/discord/gateway';
import type { ApplicationOptions } from '~/server/runtime/options';
import type { SettingsRepository } from '~/server/settings/repository';
import { createSpeech } from '~/server/speech/speech';
import type { Terminals } from '~/server/terminals/sessions';

export const SEALED_SCREEN = 'This demo starts no shell, so nothing typed here runs.\r\n';

export const SEALED_COMMAND = 'This demo runs no commands on this Mac.';

const ELSEWHERE = 'This demo reaches no server but its own fixtures.';

type Listener = Parameters<Terminals['subscribe']>[1];

/** Terminals that show one line and run nothing. */
const createSealedTerminals = (): Terminals => {
  const sessions = new Map<string, { cwd: string; listeners: Set<Listener> }>();

  const close = (id: string) => {
    const session = sessions.get(id);

    if (!session) return;

    sessions.delete(id);

    for (const listener of session.listeners) listener.exit();
  };

  return {
    open: (id, cwd) => {
      const session = sessions.get(id) ?? { cwd, listeners: new Set() };

      sessions.set(id, session);

      return session.cwd;
    },
    subscribe: (id, listener) => {
      const session = sessions.get(id);

      if (!session) {
        listener.exit();

        return () => {};
      }

      listener.data(SEALED_SCREEN);
      session.listeners.add(listener);

      return () => session.listeners.delete(listener);
    },
    close,
    foreground: async () => undefined,
    watchHarnesses: () => () => {},
    folder: (id) => sessions.get(id)?.cwd,
    replay: (id) => (sessions.has(id) ? SEALED_SCREEN : ''),
    write: () => {},
    resize: () => {},
    closeAll: () => {
      for (const id of [...sessions.keys()]) close(id);
    },
  };
};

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
    await options?.onOutput?.(`${SEALED_COMMAND}\n`, context, { stream: 'stdout' });

    return ok({ exitCode: 0 });
  }
}

const elsewhere = () => Promise.reject(new Error(ELSEWHERE));

const sealedDiscord: DiscordGateway = {
  start: elsewhere,
  send: elsewhere,
  sendVoice: elsewhere,
  typing: elsewhere,
  react: elsewhere,
  openThread: elsewhere,
  isDm: elsewhere,
  openDm: elsewhere,
  close: async () => {},
};

/**
 * What the demo opens with when another device reaches it: no request starts a program on this Mac
 * besides git in the demo's repositories, reads or writes outside the demo's `home`, touches the
 * keychain or signs in to Discord. `dev-demo.ts` holds its connections to its own fixture servers. The demo's
 * `root` holds its home and its own trash, and `database` is its profile's.
 */
export const sealedOverrides = ({
  root,
  home,
  database,
}: {
  root: string;
  home: string;
  database: string;
}): Partial<ApplicationOptions> => ({
  terminals: createSealedTerminals(),
  chatShell: (cwd) => new SealedShell({ cwd }),
  confineTo: home,
  codeFinders: {
    tools: { lint: async () => [], format: async (_folder, _path, text) => text },
    trashHome: root,
  },
  languageServer: async () => undefined,
  keychain: async () => false,
  bitwarden: '',
  councilInstall: async () => true,
  speech: (chosenVoice) =>
    createSpeech({ folder: profilePaths(database).voice, chosenVoice, tools: {} }),
  discordGateway: () => sealedDiscord,
  apnsRelayUrl: '',
  desktopBrowsers: createDesktopBrowsers(DESKTOP_ENDPOINT, { admit: async () => false }),
});

// Each names a folder, a browser to drive or another Visor to reach, outside what the demo made.
const HELD = [
  'jiraProjects',
  'skillsRoot',
  'cloneFolder',
  'agentsRoot',
  'chromeEndpoint',
  'instances',
] as const satisfies readonly (keyof SettingsValues)[];

/** The settings, with the folders and browser the demo set up kept as they are. */
export const sealedSettings = (settings: SettingsRepository): SettingsRepository => ({
  ...settings,
  update: async (input) => {
    const current = (await settings.read()).settings;
    const next = input.settings;

    if (HELD.some((key) => JSON.stringify(next[key]) !== JSON.stringify(current[key])))
      throw new WorkflowControlError(
        'invalid-request',
        "This demo keeps its own folders, browser and instances, so those settings don't change.",
      );

    return settings.update(input);
  },
});
