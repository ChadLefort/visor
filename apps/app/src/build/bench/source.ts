import { join } from 'node:path';

export const readSource = async (cwd: string) => {
  const git = (args: string[]) => {
    const child = Bun.spawnSync(['git', ...args], { cwd, env: process.env, stderr: 'pipe' });

    if (child.exitCode !== 0) {
      throw new Error(`Cannot identify bench source: git ${args.join(' ')} failed.`);
    }

    return child.stdout;
  };

  const sha = git(['rev-parse', 'HEAD']).toString().trim();
  const status = git(['status', '--porcelain=v1', '-z', '--untracked-files=all']);

  const paths = [
    ...new Set(
      [git(['ls-tree', '-r', '--name-only', '-z', 'HEAD']), git(['ls-files', '-z'])].flatMap(
        (output) => output.toString().split('\0').filter(Boolean),
      ),
    ),
  ].sort();

  const hash = new Bun.CryptoHasher('sha256');

  const fingerprints = await Promise.all(
    paths.map(async (path) => {
      const file = Bun.file(join(cwd, path));

      return (await file.exists())
        ? Bun.CryptoHasher.hash('sha256', await file.arrayBuffer(), 'hex')
        : undefined;
    }),
  );

  for (const [index, path] of paths.entries()) {
    const fingerprint = fingerprints[index];

    if (fingerprint !== undefined) hash.update(path).update('\0').update(fingerprint).update('\0');
  }

  return { sha, dirty: status.length > 0, sourceFingerprint: hash.digest('hex') };
};
