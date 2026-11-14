import { execa } from 'execa';
import { z } from 'zod';

/** A process by its pid and start time, so a reused pid is never taken for it. */
export const ProcessOwnerSchema = z.object({
  pid: z.number().int().positive(),
  started: z.string(),
});

export type ProcessOwner = z.infer<typeof ProcessOwnerSchema>;

export const readProcessOwner = async (pid: number): Promise<ProcessOwner> => {
  const result = await execa('ps', ['-o', 'lstart=', '-p', String(pid)], { reject: false });

  return { pid, started: result.exitCode === 0 ? result.stdout.trim() : '' };
};

export const ownsProcess = async (owner: ProcessOwner) =>
  Boolean(owner.started) && (await readProcessOwner(owner.pid)).started === owner.started;

/** Every live process with its group, from one look at the process table. */
export const readProcesses = async (): Promise<(ProcessOwner & { pgid: number })[]> => {
  const result = await execa('ps', ['-axo', 'pid=,pgid=,stat=,lstart=']);

  return result.stdout.split('\n').flatMap((line) => {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.+)$/);

    return match && !match[3].startsWith('Z')
      ? [{ pid: Number(match[1]), pgid: Number(match[2]), started: match[4].trim() }]
      : [];
  });
};

/** Whether anything still has the PID, without spawning `ps`. */
export const isRunning = (pid: number) => {
  try {
    process.kill(pid, 0);

    return true;
  } catch (error) {
    // Someone else's process is still there.
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
};
