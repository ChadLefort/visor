import { createHash } from 'node:crypto';
import { lstat, readdir, readFile, readlink } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';

const FORBIDDEN = new Set(['.env', '.data', '.git', '.research', '.hutch', '.DS_Store']);

/**
 * CEF on Linux loads its libraries from beside the executable, so Electrobun links each one in bin/
 * to the file of the same name in bin/cef/. Those are the only links an app may carry.
 */
export const allowedResourceLink = (path: string, target: string) =>
  /(?:^|\/)bin\/[^/]+$/.test(path) && target === `cef/${basename(path)}`;

export const allowedResourcePath = (path: string) => {
  for (const character of path) {
    if (character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127) return false;
  }

  const parts = path.split(/[\\/]/);

  return (
    parts.every(
      (part) =>
        part && part !== '..' && part !== '.' && !FORBIDDEN.has(part) && !part.startsWith('.env.'),
    ) &&
    !path.startsWith('/') &&
    !/^[a-z]:/i.test(path)
  );
};

export const inspectResources = async (root: string, forbiddenText: string[] = []) => {
  const files: { path: string; bytes: number; sha256: string }[] = [];

  const visit = async (directory: string) => {
    for (const name of (await readdir(directory)).sort()) {
      const path = join(directory, name);
      const resourcePath = relative(root, path).split(sep).join('/');

      if (!allowedResourcePath(resourcePath)) {
        throw new Error(`Forbidden packaged resource: ${resourcePath}`);
      }

      const stat = await lstat(path);

      if (stat.isSymbolicLink()) {
        if (allowedResourceLink(resourcePath, await readlink(path))) continue;

        throw new Error(`Packaged symlink: ${resourcePath}`);
      }

      if (stat.isDirectory()) {
        await visit(path);
        continue;
      }

      if (!stat.isFile()) throw new Error(`Unsupported packaged resource: ${resourcePath}`);

      const bytes = await readFile(path);

      if (
        /\.(?:js|mjs|cjs|json|html|css|txt|md|map|ts)$/.test(name) &&
        forbiddenText.some((text) => bytes.includes(text))
      ) {
        throw new Error(`Absolute build/source path in resource: ${resourcePath}`);
      }

      files.push({
        path: resourcePath,
        bytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      });
    }
  };

  await visit(root);

  return files;
};
