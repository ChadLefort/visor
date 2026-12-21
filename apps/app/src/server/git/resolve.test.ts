import { afterEach, expect, it, spyOn } from 'bun:test';

import { commitIn, gitAt, makeRepo, removeRepos, setGitIdentity } from './repo.fixture';
import { resolveCommits } from './resolve';
import { gitIn } from './run';

setGitIdentity();

afterEach(removeRepos);

const manyCommits = (path: string, count: number) => {
  const stream = Array.from({ length: count }, (_, index) => {
    const message = `Commit ${index}\n`;

    return [
      'commit refs/heads/many',
      `mark :${index + 1}`,
      'committer Owner <owner@example.com> 1700000000 +0000',
      `data ${message.length}`,
      message,
      ...(index ? [`from :${index}`] : []),
      '',
    ].join('\n');
  }).join('');

  Bun.spawnSync(['git', '-C', path, 'fast-import', '--quiet'], { stdin: Buffer.from(stream) });

  return gitAt(path, 'rev-list', 'many').split('\n');
};

it('names the commit a short or whole id stands for, with its subject', async () => {
  const { path } = await makeRepo();
  const id = await commitIn(path, 'Greet test subjects by name', { 'greeting.ts': 'hi\n' });

  expect(await resolveCommits(gitIn(path), [id.slice(0, 7), id])).toEqual({
    commits: {
      [id.slice(0, 7)]: {
        state: 'found',
        id,
        short: id.slice(0, 7),
        subject: 'Greet test subjects by name',
      },
      [id]: { state: 'found', id, short: id.slice(0, 7), subject: 'Greet test subjects by name' },
    },
  });
});

it("says an id names nothing when it's no commit here, like a file's or an unknown one", async () => {
  const { path } = await makeRepo();
  const tree = gitAt(path, 'rev-parse', 'HEAD^{tree}');

  expect(await resolveCommits(gitIn(path), ['abcdef0123', tree.slice(0, 7)])).toEqual({
    commits: { abcdef0123: { state: 'missing' }, [tree.slice(0, 7)]: { state: 'missing' } },
  });
});

it('says a short id is ambiguous when it starts more than one commit', async () => {
  const { path } = await makeRepo();
  const seen = new Map<string, string>();

  // Four digits, the shortest Git takes, share a start among a few hundred commits.
  const shared = manyCommits(path, 600)
    .map((id) => id.slice(0, 4))
    .find((prefix) => seen.has(prefix) || !seen.set(prefix, prefix));

  if (!shared) throw new Error('Expected two commits to share their first four digits.');

  expect(await resolveCommits(gitIn(path), [shared])).toEqual({
    commits: { [shared]: { state: 'ambiguous' } },
  });
});

it('names a commit it found before without asking Git again, and looks again for one it missed', async () => {
  const { path } = await makeRepo();
  const id = await commitIn(path, 'Calibrate the turrets', { 'turret.ts': 'aim\n' });
  const git = gitIn(path);
  const first = await resolveCommits(git, [id, 'abcdef0123']);
  const reads = spyOn(git, 'read');

  expect(await resolveCommits(git, [id])).toEqual({ commits: { [id]: first.commits[id] } });
  expect(reads).not.toHaveBeenCalled();
  expect(await resolveCommits(git, ['abcdef0123'])).toEqual({
    commits: { abcdef0123: { state: 'missing' } },
  });
  expect(reads).toHaveBeenCalled();
});
