import { LocalLaunchReplySchema } from '@visor/shared/build/local-launch';
import { VISOR_PROFILE } from '@visor/shared/profile/profile-layout';
import { tryParseJson } from '@visor/shared/try-parse';

import type { Wsl, WslResult } from './command';
import type { DistroReady } from './inspect';
import { installBuild, removeBuilds } from './install';
import { buildFolder, BUILDS, outdatedBuilds } from './linux-build';
import type { LinuxBuild } from './linux-build';
import { WslProblem, wslProblem } from './problem';
import { waitForVisor } from './reachable';
import { inDistro, runScript } from './script';

export type ConnectStep = { kind: 'installing'; progress?: number } | { kind: 'starting' };

export type VisorInWsl = {
  distro: string;
  origin: string;
  claim: string;
  profile: string;
  ended: Promise<void>;
  stop: () => Promise<void>;
};

type ConnectOptions = {
  wsl: Wsl;
  target: DistroReady;
  build: LinuxBuild;
  downloads: string;
  onStep: (step: ConnectStep) => void;
  signal: AbortSignal;
};

const LAUNCH_MS = 180_000;
const STOP_MS = 60_000;

const windowsPath = (distro: string, path: string) =>
  `\\\\wsl.localhost\\${distro}${path.replaceAll('/', '\\')}`;

const readReply = (result: WslResult) => {
  const reply = result.stdout
    .split('\n')
    .map((line) => LocalLaunchReplySchema.safeParse(tryParseJson(line)).data)
    .findLast((line) => line !== undefined);

  if (!reply) {
    throw wslProblem(result.exitCode === 0 ? { ...result, stdout: '' } : result, 'start-failed');
  }

  if ('error' in reply) throw new WslProblem(reply.error.code, reply.error.message);

  return reply;
};

// oxlint-disable-next-line visor/comments -- WSL stops a distro about 15 seconds after the last program that wsl.exe started in it ends
/** Held until `stop`, so the distro stays up while Visor installs, and this app hears if it goes. */
export const connectVisor = async (options: ConnectOptions): Promise<VisorInWsl> => {
  const { wsl, target, build, onStep, signal } = options;
  const own = buildFolder(build, target.arch);

  const durable = (
    command: 'launch' | 'stop',
    limits: { timeoutMs: number; signal?: AbortSignal },
  ) =>
    runScript(wsl, target, {
      body: `exec "${BUILDS}/$1/visor" durable ${command}`,
      values: [own],
      ...limits,
    });

  const hold = wsl.hold(inDistro(target, 'cat'));

  try {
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

    const { origin, claim } = readReply(await durable('launch', { timeoutMs: LAUNCH_MS, signal }));

    if (!(await waitForVisor(origin, signal))) throw new WslProblem('unreachable', origin);

    let stopped = false;
    const ended = Promise.withResolvers<void>();

    void hold.ended.then(() => {
      if (!stopped) ended.resolve();
    });

    return {
      distro: target.distro,
      origin,
      claim,
      profile: windowsPath(target.distro, `${target.home}/${VISOR_PROFILE}`),
      ended: ended.promise,
      stop: async () => {
        const result = await durable('stop', { timeoutMs: STOP_MS });

        if (result.exitCode !== 0) throw wslProblem(result, 'stop-failed');

        stopped = true;
        hold.release();
      },
    };
  } catch (error) {
    hold.release();

    throw error;
  }
};
