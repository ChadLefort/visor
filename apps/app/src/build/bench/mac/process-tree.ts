import { descendants, parseMemory, parseProcesses } from './process-list';

const run = (command: string[]) => Bun.spawnSync(command, { stdout: 'pipe' }).stdout.toString();

const chrome = () => {
  const processes = parseProcesses(run(['ps', '-axo', 'pid=,ppid=,time=,comm=']));

  const [browser] = processes.filter(
    ({ parent, name }) => parent === process.pid && /chrom/i.test(name),
  );

  if (!browser) throw new Error('The bench runs no Chrome.');

  return [browser, ...descendants(browser.pid, processes)];
};

export const chromeCpu = () => chrome().reduce((total, { cpuMs }) => total + cpuMs, 0);

// oxlint-disable-next-line visor/comments -- top's MEM column is the footprint Activity Monitor shows
/** What the bench's Chrome holds, every process of it, in the footprint the Mac app's own reading counts. */
export const chromeMemory = () => {
  const held = parseMemory(run(['top', '-l', '1', '-stats', 'pid,mem']));

  return chrome().reduce((total, { pid }) => total + (held.get(pid) ?? 0), 0);
};
