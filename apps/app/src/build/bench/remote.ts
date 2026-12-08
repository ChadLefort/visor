import * as z from 'zod/mini';

import { root } from './build';
import { ResultSchema } from './metrics';
import type { Result } from './metrics';
import { ownCleanup } from './process';

// oxlint-disable-next-line visor/comments -- macOS keychains stay locked over ssh
// `bun run bench --only ios --host <ssh-host>` runs the iPhone bench on another Mac and brings its
// result back. Over plain ssh the login keychain stays locked, so signing for a phone fails with
// errSecInternalComponent. A LaunchAgent bootstrapped into the host's `gui/<uid>` domain runs in
// the logged-in session, whose keychain is unlocked, and `launchctl asuser` needs root.
const LABEL = 'com.visor.bench-remote';
const REPO = 'development/visor';
const CHECKOUT = `${REPO}.ci`;
const STATE = 'Library/Caches/visor-bench-remote';
const POLL_MS = 10_000;
const LOST_POLLS = 30;
const RUN_LIMIT_MS = 3 * 60 * 60 * 1000;

const SSH = [
  'ssh',
  '-o',
  'BatchMode=yes',
  '-o',
  'ConnectTimeout=10',
  '-o',
  'ServerAliveInterval=15',
  '-o',
  'ServerAliveCountMax=4',
];

export type Remote = { host: string; device?: string; realChat?: string };

const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

export const remoteOf = (remote: Remote): Remote => {
  if (!/^[\w.@-]+$/.test(remote.host) || remote.host.startsWith('-')) {
    throw new Error(`--host ${remote.host} isn't an ssh host name.`);
  }

  if (remote.device !== undefined && !/^[\dA-Fa-f-]+$/.test(remote.device)) {
    throw new Error(`--device ${remote.device} isn't a phone's UDID.`);
  }

  if (remote.realChat && /\p{Cc}/u.test(remote.realChat)) {
    throw new Error("VISOR_BENCH_REAL can't hold a newline or other control character.");
  }

  return remote;
};

// oxlint-disable-next-line visor/comments -- ssh runs commands through the login shell
/** ssh runs its command through the host's login shell, so the script goes in as one quoted word. */
export const sshCommand = (host: string, script: string) => [
  ...SSH,
  host,
  '/bin/sh',
  '-c',
  quote(script),
];

const pushCommand = (host: string, sha: string) => [
  'git',
  'push',
  '--force',
  '--quiet',
  `${host}:${REPO}`,
  `${sha}:refs/ci/run`,
];

const JOB = `gui/$(id -u)/${LABEL}`;

// oxlint-disable-next-line visor/comments -- launchctl print's indentation
// `launchctl print` indents a job's own keys with one tab and its children's with more.
const jobField = (field: string) =>
  `printf '%s\\n' "$job" | awk -F' = ' '/^\\t${field} = /{print $2; exit}'`;

const PREFLIGHT_EXIT: Record<number, string> = {
  3: `has no checkout at ~/${CHECKOUT}. Make one with: git -C ~/${REPO} worktree add --detach ~/${CHECKOUT}`,
  4: 'has nobody logged in at its screen, which the bench needs for Xcode and the keychain.',
  5: `is already running a bench. Wait for it, or stop it there with: launchctl bootout gui/$(id -u)/${LABEL}`,
};

export const preflightScript = ({ device }: Remote) =>
  [
    'cd "$HOME" || exit 1',
    `test -e ${CHECKOUT}/.git || exit 3`,
    'launchctl print gui/$(id -u) >/dev/null 2>&1 || exit 4',
    `if job=$(launchctl print ${JOB} 2>/dev/null); then`,
    `  test "$(${jobField('state')})" = running && exit 5`,
    `  launchctl bootout ${JOB}`,
    'fi',
    ...(device
      ? [
          'DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun devicectl list devices --json-output /dev/stdout -q',
        ]
      : []),
  ].join('\n');

export const runScript = ({ device, realChat }: Remote, sha: string) =>
  [
    'set -eu',
    'export PATH="$HOME/.bun/bin:$PATH"',
    'eval "$(/opt/homebrew/bin/brew shellenv)"',
    'export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer',
    ...(realChat ? [`export VISOR_BENCH_REAL=${quote(realChat)}`] : []),
    `cd "$HOME/${CHECKOUT}"`,
    `git fetch --quiet "$HOME/${REPO}" refs/ci/run`,
    `git checkout --quiet --force --detach ${sha}`,
    'bun install --frozen-lockfile',
    'cd apps/app',
    // oxlint-disable-next-line visor/comments -- launchctl bootout sends SIGTERM
    // exec, so bootout's SIGTERM reaches the bench, which stops its demo and deletes its simulator.
    `exec bun src/build/bench/cli.ts --only ios --no-fail${device ? ` --device ${device}` : ''}`,
  ].join('\n');

// oxlint-disable-next-line visor/comments -- launchd's throttling and exit timeout
// Interactive keeps launchd from throttling the bench's CPU and I/O, and the exit timeout gives it
// time to clean up after a SIGTERM before launchd sends SIGKILL.
const agentPlist = () => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${LABEL}</string>
<key>ProgramArguments</key><array><string>/bin/sh</string><string>$HOME/${STATE}/run.sh</string></array>
<key>StandardOutPath</key><string>$HOME/${STATE}/log</string>
<key>StandardErrorPath</key><string>$HOME/${STATE}/log</string>
<key>RunAtLoad</key><true/>
<key>ProcessType</key><string>Interactive</string>
<key>ExitTimeOut</key><integer>60</integer>
</dict></plist>`;

export const launchScript = (remote: Remote, sha: string) =>
  [
    'set -e',
    `mkdir -p "$HOME/${STATE}"`,
    `cd "$HOME/${STATE}"`,
    'rm -f log',
    "cat >run.sh <<'VISOR_RUN'",
    runScript(remote, sha),
    'VISOR_RUN',
    'cat >agent.plist <<VISOR_AGENT',
    agentPlist(),
    'VISOR_AGENT',
    `launchctl bootstrap gui/$(id -u) "$HOME/${STATE}/agent.plist"`,
  ].join('\n');

export const pollScript = (offset: number) =>
  [
    `job=$(launchctl print ${JOB} 2>/dev/null) || { echo gone; exit 0; }`,
    `printf '%s\\n%s\\n' "$(${jobField('state')})" "$(${jobField('last exit code')})"`,
    `tail -c +${offset + 1} "$HOME/${STATE}/log" 2>/dev/null || true`,
  ].join('\n');

export const readPoll = (stdout: string) => {
  const [state = '', code = '', ...log] = stdout.split('\n');

  return {
    state,
    exitCode: /^-?\d+$/.test(code) ? Number(code) : undefined,
    log: log.join('\n'),
  };
};

const RESULT_SCRIPT = `cd "$HOME/${CHECKOUT}/apps/app/perf/results" && cat "$(find . -maxdepth 1 -name '*.json' -newer "$HOME/${STATE}/run.sh" | head -1)"`;

const STOP_SCRIPT = `launchctl bootout ${JOB} 2>/dev/null; rm -f "$HOME/${STATE}/agent.plist"`;

const DevicesSchema = z.object({
  result: z.object({
    devices: z.array(
      z.object({
        properties: z.object({
          hardware: z.object({ udid: z.optional(z.string()) }),
          connection: z.optional(z.object({ transportType: z.optional(z.string()) })),
        }),
      }),
    ),
  }),
});

export const phoneTransport = (devicectl: string, udid: string) =>
  DevicesSchema.parse(JSON.parse(devicectl)).result.devices.find(
    ({ properties }) => properties.hardware.udid?.toLowerCase() === udid.toLowerCase(),
  )?.properties.connection?.transportType;

export type Ran = { stdout: string; stderr: string; code: number };

export type Link = { run: (command: string[]) => Promise<Ran>; wait: () => Promise<void> };

const overSsh: Link = {
  run: async (command) => {
    const child = Bun.spawn(command, { cwd: root, stdout: 'pipe', stderr: 'pipe' });

    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);

    return { stdout, stderr: stderr.trim(), code };
  },
  wait: () => Bun.sleep(POLL_MS),
};

const onHost = async ({ run }: Link, host: string, script: string) => {
  const ran = await run(sshCommand(host, script));

  if (ran.code === 255) throw new Error(`Can't reach ${host} over ssh: ${ran.stderr}`);

  return ran;
};

const preflight = async (link: Link, remote: Remote) => {
  const { stdout, stderr, code } = await onHost(link, remote.host, preflightScript(remote));

  const refused = PREFLIGHT_EXIT[code];

  if (refused) throw new Error(`${remote.host} ${refused}`);

  if (code !== 0) throw new Error(`Checking ${remote.host} failed: ${stderr}`);

  const transport = remote.device && phoneTransport(stdout, remote.device);

  if (remote.device && transport !== 'wired') {
    throw new Error(
      `The phone ${remote.device} isn't on a cable to ${remote.host} (devicectl: ${transport || 'not listed'}).`,
    );
  }
};

const bench = (line: string) => /^(bench|Warning):/.test(line);

const awaitJob = async (link: Link, host: string, progress: (message: string) => void) => {
  const deadline = Date.now() + RUN_LIMIT_MS;
  let offset = 0;
  let log = '';
  let lost = 0;

  while (Date.now() < deadline) {
    await link.wait();

    const ran = await link.run(sshCommand(host, pollScript(offset)));

    if (ran.code !== 0) {
      lost += 1;

      if (lost >= LOST_POLLS) throw new Error(`Lost ${host}: ${ran.stderr}`);

      continue;
    }

    lost = 0;

    const poll = readPoll(ran.stdout);

    if (poll.state === 'gone') throw new Error(`The bench job on ${host} was stopped.`);

    offset += Buffer.byteLength(poll.log);
    log += poll.log;

    for (const line of poll.log.split('\n').filter(bench)) progress(`${host}: ${line}`);

    if (poll.state === 'not running') return { exitCode: poll.exitCode, log };
  }

  throw new Error(`The bench on ${host} ran past ${RUN_LIMIT_MS / 3_600_000} hours.`);
};

const fetchResult = async (link: Link, host: string) => {
  const { stdout, code } = await onHost(link, host, RESULT_SCRIPT);

  return code === 0 && stdout ? ResultSchema.parse(JSON.parse(stdout)) : undefined;
};

export const measureOnHost = async (
  remote: Remote,
  sha: string,
  result: Result,
  progress: (message: string) => void,
  link = overSsh,
) => {
  const { host } = remoteOf(remote);

  if (!/^[\da-f]{40}$/.test(sha)) throw new Error(`${sha} isn't a commit.`);

  progress(`bench: checking ${host}`);
  await preflight(link, remote);

  const pushed = await link.run(pushCommand(host, sha));

  if (pushed.code !== 0) {
    throw new Error(`Pushing ${sha.slice(0, 12)} to ${host} failed: ${pushed.stderr}`);
  }

  const stopJob = () => link.run(sshCommand(host, STOP_SCRIPT)).then(() => {});
  const release = ownCleanup(stopJob);

  try {
    const launched = await onHost(link, host, launchScript(remote, sha));

    if (launched.code !== 0) {
      throw new Error(`Starting the bench on ${host} failed: ${launched.stderr}`);
    }

    progress(`bench: running on ${host}, logging to ~/${STATE}/log there`);

    const { exitCode, log } = await awaitJob(link, host, progress);
    const measured = await fetchResult(link, host);

    if (measured) {
      Object.assign(result, measured, { machine: { ...measured.machine, host } });
    }

    if (exitCode !== 0 || !measured) {
      throw new Error(
        `The bench on ${host} failed (exit ${exitCode ?? 'unknown'}):\n${log.split('\n').slice(-40).join('\n')}`,
      );
    }
  } finally {
    release();
    await stopJob();
  }
};
