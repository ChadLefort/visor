/**
 * Writes made-up history into a fresh repository through git fast-import, fast enough for 100,000
 * commits: `lines` long-lived branches that commit side by side and merge back into main now and
 * then, `branches` more branch names and `tags` tags at commits spread through it. The same
 * sizes always give the same repository.
 */
export type HistoryShape = {
  commits: number;
  lines: number;
  branches: number;
  tags: number;
  /** Merge a line back into main once every this many commits. */
  mergeEvery: number;
};

const START = Date.UTC(2020, 0, 1) / 1000;

// A small deterministic generator, so a shape always makes the same history.
const random = (seed: number) => () => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;

  return seed / 2_147_483_648;
};

const data = (text: string) => `data ${Buffer.byteLength(text)}\n${text}\n`;

const commitBlock = (ref: string, mark: number, at: number, message: string, parents: number[]) =>
  [
    `commit ${ref}\n`,
    `mark :${mark}\n`,
    `author Owner <owner@example.com> ${START + at * 60} +0000\n`,
    `committer Owner <owner@example.com> ${START + at * 60} +0000\n`,
    data(message),
    ...parents.map((parent, index) => `${index ? 'merge' : 'from'} :${parent}\n`),
    `M 644 inline ${ref.split('/').at(-1)}.txt\n`,
    data(`${mark}\n`),
  ].join('');

/** The fast-import stream for a shape. */
const historyStream = ({ commits, lines, branches, tags, mergeEvery }: HistoryShape) => {
  const next = random(commits + lines);
  const parts: string[] = [commitBlock('refs/heads/main', 1, 0, 'Start', [])];
  const tips: (number | undefined)[] = Array.from({ length: lines }, () => undefined);
  let main = 1;

  for (let mark = 2; mark <= commits; mark++) {
    const line = Math.floor(next() * (lines + 1)) - 1;

    if (line < 0 || mark % mergeEvery === 0) {
      // Lines take turns merging, so each stays open across the others' merges, as busy teams do.
      const merged = Math.floor(mark / mergeEvery) % lines;
      const from = mark % mergeEvery === 0 ? tips[merged] : undefined;

      parts.push(
        commitBlock('refs/heads/main', mark, mark, `Main ${mark}`, from ? [main, from] : [main]),
      );
      main = mark;

      if (from) tips[merged] = undefined;
    } else {
      parts.push(
        commitBlock(`refs/heads/line-${line}`, mark, mark, `Line ${line} change ${mark}`, [
          tips[line] ?? main,
        ]),
      );
      tips[line] = mark;
    }
  }

  for (let index = 0; index < branches; index++)
    parts.push(`reset refs/heads/feature-${index}\nfrom :${1 + Math.floor(next() * commits)}\n\n`);

  for (let index = 0; index < tags; index++)
    parts.push(`reset refs/tags/v${index}\nfrom :${1 + Math.floor(next() * commits)}\n\n`);

  return parts.join('');
};

/** Fills a new repository at `path` with the shape's history, checked out on main. */
export const writeHistory = async (path: string, shape: HistoryShape) => {
  const run = (args: string[], stdin?: Blob) => {
    const result = Bun.spawnSync(['git', '-C', path, ...args], {
      env: process.env,
      stdin: stdin ?? 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    });

    if (result.exitCode) throw new Error(`git ${args[0]}: ${result.stderr}`);
  };

  run(['init', '-q', '-b', 'main']);
  run(['fast-import', '--quiet'], new Blob([historyStream(shape)]));
  run(['reset', '-q', '--hard', 'main']);
};
