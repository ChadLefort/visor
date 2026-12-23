type Process = { pid: number; parent: number; cpuMs: number; name: string };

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
