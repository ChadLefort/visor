export type RexPlatform = {
  system: 'Darwin' | 'Linux';
  home: string;
  runtime: string;
  uid: string;
};

// oxlint-disable-next-line visor/comments
// One fixed command, wrapped in sh so a fish or csh login shell runs it the same.
export const PROBE_COMMAND = `sh -c 'printf "%s\\n" "$(uname -s)" "$HOME" "\${XDG_RUNTIME_DIR:-}" "$(id -u)"'`;

// oxlint-disable-next-line visor/comments
// ssh expands % tokens and ${VAR} in a forwarded socket path, so the host's answer gets only these.
const PATH = /^\/[A-Za-z0-9._/-]*$/;

export const parseProbe = (output: string): RexPlatform | undefined => {
  const lines = output.endsWith('\n') ? output.slice(0, -1).split('\n') : output.split('\n');

  if (lines.length !== 4) return undefined;

  const [system, home = '', runtime = '', uid = ''] = lines;

  if (system !== 'Darwin' && system !== 'Linux') return undefined;

  if (!PATH.test(home) || (runtime && !PATH.test(runtime)) || !/^\d{1,10}$/.test(uid)) {
    return undefined;
  }

  return { system, home, runtime, uid };
};

export const remoteSocket = ({ system, home, runtime, uid }: RexPlatform) =>
  system === 'Darwin'
    ? `${home}/Library/Application Support/rex/server.sock`
    : `${runtime || `/run/user/${uid}`}/rex/server.sock`;
