type Process = { pid: number; parent: number; cpuMs: number; name: string };

const run = (command: string[]) => Bun.spawnSync(command, { stdout: 'pipe' }).stdout.toString();

const milliseconds = (time: string) =>
  time.split(':').reduce((total, part) => total * 60 + Number(part), 0) * 1000;

export const parseProcesses = (listed: string): Process[] =>
  listed
    .trim()
    .split('\n')
    .map((line) => {
      const [pid, parent, time, ...name] = line.trim().split(/\s+/);

      return {
        pid: Number(pid),
        parent: Number(parent),
        cpuMs: milliseconds(time),
        name: name.join(' '),
      };
    });

export const descendants = (root: number, processes: Process[]): Process[] =>
  processes
    .filter(({ parent }) => parent === root)
    .flatMap((child) => [child, ...descendants(child.pid, processes)]);

const UNITS = 'BKMG';

export const parseMemory = (listed: string) =>
  new Map(
    [...listed.matchAll(/^\s*(\d+)\s+(\d+)([BKMG])/gm)].map(([, pid, size, unit]) => [
      Number(pid),
      Number(size) * 1024 ** UNITS.indexOf(unit),
    ]),
  );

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
