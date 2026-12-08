import { DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';
import type { PortRange } from '@visor/shared/network';

import type { Result } from '../result';
import { isRunning, ownsProcess, readProcessOwner } from './process-owner';
import { runCapture } from './shell';

export type RunningProcess = {
  port: number;
  pid: number;
  process: string;
  detail: string;
};

const detectProcessDetail = (fullCmd: string): string => {
  if (fullCmd.includes('--inspect') || fullCmd.includes('--debug')) {
    return '(node debugger)';
  }

  if (fullCmd.includes('vite')) return '(vite dev server)';

  if (fullCmd.includes('nest')) return '(nest cli)';

  if (fullCmd.includes('next')) return '(next.js)';

  if (fullCmd.includes('webpack')) return '(webpack dev server)';

  if (fullCmd.includes('nodemon')) return '(nodemon)';

  const scriptMatch = fullCmd.match(/\/([^/]+\.js)/);

  if (scriptMatch) return `(${scriptMatch[1].slice(0, 20)})`;

  return '';
};

const EXCLUDED_PROCESSES = [
  /Raycast/i,
  /Electron/i,
  /Code Helper/i,
  /Chrome/i,
  /Chromium/i,
  /Safari/i,
  /Firefox/i,
  /Slack/i,
  /Discord/i,
  /Spotify/i,
  /1Password/i,
  /Ghostty/i,
  /iTerm/i,
  /Terminal/i,
  /copilot/i,
  /^pi(?:$|\s)/,
  /pi-coding-agent/i,
  /fff-mcp/i,
  // Visor's own app and backend, which a dev-server sweep must never take down: anything inside the
  // Mac app, and the backend's entry wherever the app is installed.
  /Visor[^/]*\.app\//,
  new RegExp(`/${DESKTOP_RUNTIME.daemon.replaceAll('.', String.raw`\.`)}(?:\\s|$)`),
];

export const parseLsofOutput = (
  output: string,
  matchers: string[] = ['vite', 'nest', String.raw`^node\s`],
): RunningProcess[] => {
  const lines = output.split('\n').filter(Boolean);
  const processes: RunningProcess[] = [];
  const seenPorts = new Set<number>();

  const matcherRegexes = matchers.map((m) => new RegExp(m));
  const listenLines = lines.filter((line) => line.includes('LISTEN'));

  for (const line of listenLines) {
    const matchesAny = matcherRegexes.some((re) => re.test(line));

    if (!matchesAny) continue;

    const parts = line.split(/\s+/);

    if (parts.length < 9) continue;

    const processName = parts[0];
    const pid = Number.parseInt(parts[1], 10);
    const addrPort = parts[8];
    const port = Number.parseInt(addrPort.split(':').pop() || '', 10);

    if (Number.isNaN(port) || Number.isNaN(pid)) continue;

    if (seenPorts.has(port)) continue;

    seenPorts.add(port);

    processes.push({
      port,
      pid,
      process: processName,
      detail: '',
    });
  }

  return processes;
};

const parsePsOutput = (stdout: string) => {
  const commandsByPid = new Map<number, string>();

  for (const line of stdout.trim().split('\n')) {
    const trimmed = line.trim();
    const match = trimmed.match(/^(\d+)\s+(.*)$/);

    if (!match) continue;

    const pid = Number.parseInt(match[1], 10);
    const command = match[2].trim();

    if (!Number.isNaN(pid)) {
      commandsByPid.set(pid, command);
    }
  }

  return commandsByPid;
};

const isExcludedProcess = (command: string) =>
  EXCLUDED_PROCESSES.some((regex) => regex.test(command));

const enrichProcesses = (processes: RunningProcess[], commandsByPid: Map<number, string>) => {
  const filtered: RunningProcess[] = [];

  for (const process of processes) {
    const command = commandsByPid.get(process.pid);

    if (command) {
      if (isExcludedProcess(command)) continue;

      process.detail = detectProcessDetail(command);
    }

    filtered.push(process);
  }

  return filtered;
};

export const getRunningProcesses = async (
  matchers?: string[],
  run = runCapture,
): Promise<RunningProcess[]> => {
  const result = await run('lsof', ['-i', '-P', '-n']);

  if (!result.stdout) {
    if (result.exitCode !== 0 && result.stderr.trim()) {
      throw new Error(`Unable to inspect running processes: ${result.stderr.trim()}`);
    }

    return [];
  }

  const processes = parseLsofOutput(result.stdout, matchers);

  if (processes.length === 0) return [];

  const pids = processes.map((process) => String(process.pid));
  const psResult = await run('ps', ['-p', pids.join(','), '-o', 'pid=,args=']);

  const commandsByPid =
    psResult.exitCode === 0 && psResult.stdout
      ? parsePsOutput(psResult.stdout)
      : new Map<number, string>();

  return enrichProcesses(processes, commandsByPid);
};

// Checked without `ps`: the PID was ours a moment ago, and nothing reuses one that quickly.
const waitForExit = async (pid: number, running: (pid: number) => boolean) => {
  for (const deadline = Date.now() + 500; ;) {
    if (!running(pid)) return true;

    if (Date.now() >= deadline) return false;

    await new Promise((resolve) => {
      setTimeout(resolve, 25);
    });
  }
};

const localProcesses = { run: runCapture, owner: readProcessOwner, running: isRunning };

export const killProcess = async (
  pid: number,
  { run, owner: readOwner, running } = localProcesses,
): Promise<Result<{ method: string }>> => {
  const owner = await readOwner(pid);

  if (!owner.started) return { ok: true, data: { method: 'killed' } };

  for (const [signal, target] of [
    ['-TERM', -pid],
    ['-TERM', pid],
    ['-9', -pid],
    ['-9', pid],
  ] as const) {
    if (!(await ownsProcess(owner, readOwner))) {
      return { ok: true, data: { method: 'killed' } };
    }

    await run('kill', [signal, String(target)]);

    if (await waitForExit(pid, running)) {
      return { ok: true, data: { method: signal === '-9' ? 'force killed' : 'killed' } };
    }
  }

  return { ok: false, error: `Failed to kill process ${pid}` };
};

export const filterByPortRange = (processes: RunningProcess[], { min, max }: PortRange) =>
  processes.filter((process) => process.port >= min && process.port <= max);
