// oxlint-disable-next-line visor/comments
/**
 * Source for a child probe that says what changed under its HOME while the code under test ran: it
 * notes every file and directory as the probe starts, and `settled()` answers with the ones that are
 * new, gone or different by then, by name. Compared rather than watched, since a watcher hears the
 * test's own setup late, in any order, and can't tell it from the code's writes.
 */
export const WRITE_CHECK = `
  import { lstatSync as probeStat, readdirSync as probeList } from 'node:fs';
  const probeSeen = () =>
    new Map(
      probeList(process.env.HOME, { recursive: true }).map((name) => {
        const entry = probeStat(process.env.HOME + '/' + name);
        return [String(name), [entry.mtimeMs, entry.size, entry.mode].join(':')];
      }),
    );
  const probeBefore = probeSeen();
  const settled = () => {
    const after = probeSeen();
    return [...new Set([...probeBefore.keys(), ...after.keys()])]
      .filter((name) => probeBefore.get(name) !== after.get(name))
      .sort();
  };
`;
