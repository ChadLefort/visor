import { BackendSignInSchema, SIGN_IN_CLAIM_MS } from '@visor/shared/auth/backend-sign-in';
import { LocalLaunchReplySchema } from '@visor/shared/build/local-launch';
import { WINDOWS_BUILDS } from '@visor/shared/build/terminal-package.node';
import { VISOR_PROFILE } from '@visor/shared/profile/profile-layout';
import { tryParseJson } from '@visor/shared/try-parse';
import * as z from 'zod/mini';

import type { Wsl, WslResult } from './command';
import type { DistroReady } from './inspect';
import { installBuild, removeBuilds } from './install';
import { buildFolder, BUILDS, outdatedBuilds } from './linux-build';
import type { LinuxArch, LinuxBuild } from './linux-build';
import { WslProblem, wslProblem } from './problem';
import { waitForVisor } from './reachable';
import { inDistro, runScript } from './script';

export type ConnectStep = { kind: 'installing'; progress?: number } | { kind: 'starting' };

export type VisorInWsl = {
  distro: string;
  origin: string;
  claimSession: () => Promise<{ claim: string }>;
  profile: string;
  ended: Promise<void>;
  stop: () => Promise<void>;
  arch: LinuxArch;
  onUpdateAsked: (asked: () => void) => void;
  updateDownloaded: (percent: number) => void;
  refuseUpdate: (reason: string) => Promise<void>;
};

type ConnectOptions = {
  wsl: Wsl;
  target: DistroReady;
  build: LinuxBuild;
  downloads: string;
  onStep: (step: ConnectStep) => void;
  signal: AbortSignal;
  takeUpdateFailure?: () => string | undefined;
};

const LAUNCH_MS = 180_000;
const SESSION_MS = 20_000;
const STOP_MS = 60_000;

const REQUESTS = `"${BUILDS}/${WINDOWS_BUILDS.requests}"`;
const FAILURE = `"${BUILDS}/${WINDOWS_BUILDS.failure}"`;
const PROGRESS = `"${BUILDS}/${WINDOWS_BUILDS.progress}"`;

// oxlint-disable-next-line visor/comments -- a shell gives a command it runs in the background no input, unless told otherwise
/**
 * Holds the distro until its own input ends, and prints what the backend asks of this app: a pipe
 * opened to read and write never comes to an end, and one nobody reads tells the backend so. What
 * comes in is how much of an update this app has downloaded.
 */
const HOLD = `{
cd || exit
mkdir -p "${BUILDS}"
rm -f ${REQUESTS}
mkfifo -m 600 ${REQUESTS}
cat <>${REQUESTS} &
while read -r percent; do echo "$percent" >${PROGRESS}; done
kill $!
rm -f ${REQUESTS} ${PROGRESS}
exit
}
`;

const sayFailure = (value: '$1' | '$2') =>
  `printf '%s' "${value}" >${FAILURE}.new && mv ${FAILURE}.new ${FAILURE}`;

const updateRequests = () => {
  let listener: (() => void) | undefined;
  let early = false;

  return {
    heard: (line: string) => {
      if (line !== WINDOWS_BUILDS.update) return;

      if (listener) listener();
      else early = true;
    },
    listen: (asked: () => void) => {
      listener = asked;

      if (early) asked();
    },
  };
};

const windowsPath = (distro: string, path: string) =>
  `\\\\wsl.localhost\\${distro}${path.replaceAll('/', '\\')}`;

const lastJson = <Schema extends z.ZodMiniType>(schema: Schema, { stdout }: WslResult) =>
  stdout
    .split('\n')
    .map((line) => z.safeParse(schema, tryParseJson(line)).data)
    .findLast((line) => line !== undefined);

const readReply = (result: WslResult) => {
  const reply = lastJson(LocalLaunchReplySchema, result);

  if (!reply) {
    throw wslProblem(result.exitCode === 0 ? { ...result, stdout: '' } : result, 'start-failed');
  }

  if ('error' in reply) throw new WslProblem(reply.error.code, reply.error.message);

  return reply;
};

// oxlint-disable-next-line visor/comments -- WSL stops a distro about 15 seconds after the last program that wsl.exe started in it ends
/**
 * Holds the distro from the launch until `stop`, so it stays up and this app hears if it goes. A
 * launch that is cancelled or can't be reached stops the backend it started, and leaves one it joined.
 */
export const connectVisor = async (options: ConnectOptions): Promise<VisorInWsl> => {
  const { wsl, target, build, onStep, signal } = options;
  const own = buildFolder(build, target.arch);

  const durable = (command: 'session' | 'stop', timeoutMs: number) =>
    runScript(wsl, target, {
      body: `exec "${BUILDS}/$1/visor" durable ${command}`,
      values: [own],
      timeoutMs,
    });

  // oxlint-disable-next-line visor/comments -- the backend reads the file once, when it starts
  // So an older reason goes, and one from the update before this launch is there in time.
  const launch = () =>
    runScript(wsl, target, {
      body: `if [ -n "$2" ]; then ${sayFailure('$2')}; else rm -f ${FAILURE}; fi
exec "${BUILDS}/$1/visor" durable launch`,
      values: [own, options.takeUpdateFailure?.() ?? ''],
      timeoutMs: LAUNCH_MS,
    });

  if (!target.builds.includes(own)) {
    onStep({ kind: 'installing' });
    await installBuild({
      ...options,
      onProgress: (progress) => onStep({ kind: 'installing', progress }),
    });
  }

  onStep({ kind: 'starting' });

  // oxlint-disable-next-line visor/comments -- `visor durable launch` keeps an older backend unless the files it runs from are gone
  // Clearing the older copies first is what makes an update take effect.
  await removeBuilds(options, { own, outdated: outdatedBuilds(target.builds, own) });

  const requests = updateRequests();
  const hold = wsl.hold(inDistro(target, 'sh', '-s', 'hold'), HOLD, requests.heard);
  let started = false;

  try {
    // oxlint-disable-next-line visor/comments -- ending `durable launch` early leaves the backend it started coming up
    // So it runs to its end, also when cancelled, and what it started can then be stopped.
    const reply = readReply(await launch());
    const { origin, claim } = reply;
    const claimedAt = performance.now();

    started = reply.started;

    if (!(await waitForVisor(origin, signal))) throw new WslProblem('unreachable', origin);

    let stopped = false;
    const ended = Promise.withResolvers<void>();

    void hold.ended.then(() => {
      if (!stopped) ended.resolve();
    });

    return {
      distro: target.distro,
      origin,
      claimSession: async () => {
        if (performance.now() - claimedAt < SIGN_IN_CLAIM_MS / 2) return { claim };

        const fresh = await durable('session', SESSION_MS);
        const signIn = lastJson(BackendSignInSchema, fresh);

        if (!signIn) throw wslProblem(fresh, 'no-claim');

        return signIn;
      },
      profile: windowsPath(target.distro, `${target.home}/${VISOR_PROFILE}`),
      ended: ended.promise,
      stop: async () => {
        const result = await durable('stop', STOP_MS);

        if (result.exitCode !== 0) throw wslProblem(result, 'stop-failed');

        stopped = true;
        hold.release();
      },
      arch: target.arch,
      onUpdateAsked: requests.listen,
      updateDownloaded: (percent) => hold.tell(String(percent)),
      refuseUpdate: async (reason) => {
        await runScript(wsl, target, {
          body: sayFailure('$1'),
          values: [reason],
          timeoutMs: SESSION_MS,
        });
      },
    };
  } catch (error) {
    if (started) await durable('stop', STOP_MS);

    hold.release();
    signal.throwIfAborted();

    throw error;
  }
};
