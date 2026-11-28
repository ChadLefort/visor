import { captureGit } from '~/server/processes/git';

/** A repository as its origin remote names it, the same on every machine, like github.com/owner/site. */
const remoteIdentity = (url: string) => {
  const match = /^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^/:]+)(?::\d+)?[:/](.+?)(?:\.git)?\/?$/i.exec(
    url.trim(),
  );

  return match?.[1] && match[2] ? `${match[1]}/${match[2]}`.toLowerCase() : undefined;
};

/** Which repository a checkout is, by its origin remote, if it has one. */
export const repositoryIdentity = async (path: string) => {
  const { stdout, code } = await captureGit(['-C', path, 'remote', 'get-url', 'origin'], {
    stderr: 'ignore',
  });

  return code === 0 ? remoteIdentity(stdout) : undefined;
};

/** The first of these checkouts that is the given repository, wherever it sits on this machine. */
export const checkoutOf = async (paths: string[], identity: string) => {
  const identities = await Promise.all(paths.map(repositoryIdentity));

  return paths[identities.indexOf(identity)];
};
