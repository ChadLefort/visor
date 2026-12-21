import type { ResultPromise } from 'execa';

// oxlint-disable-next-line visor/comments -- Docker and ssh don't forward signals to the remote command
// The stdin heartbeat survives Docker's and ssh's missing signal forwarding, even a killed host group.
export const SUPERVISE = `
cleanup_file=$1
shift
group=
watcher=
cleanup() {
  trap '' INT TERM HUP
  # Only signalled: Bash 5 can wait forever for a watcher it already reaped, leaving the group running.
  if [ -n "$watcher" ]; then kill "$watcher" 2>/dev/null || true; fi
  if [ -n "$group" ] && kill -0 -- "-$group" 2>/dev/null; then
    kill -TERM -- "-$group" 2>/dev/null || true
    sleep 0.5
    kill -KILL -- "-$group" 2>/dev/null || true
  fi
  if [ -n "$cleanup_file" ]; then rm -f -- "$cleanup_file"; fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP
IFS= read -r -t 2 input || exit 143
exec 3<&0
printf '%s' "$input" | base64 -d | setsid -- "$@" 3<&- &
group=$!
unset input
(
  while IFS= read -r -t 2 message; do
    case "$message" in
      INT|TERM) kill -"$message" "$$"; exit ;;
    esac
  done
  kill -TERM "$$"
) <&3 3<&- &
watcher=$!
wait "$group"
exit $?
`;

export type SuperviseOptions = {
  input?: string;
  stream?: boolean;
  heartbeat?: boolean;
  detached?: boolean;
};

export const forwardSignals = (child: ResultPromise, options: SuperviseOptions) => {
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let stopping = false;

  const signal = (name: 'SIGINT' | 'SIGTERM') => {
    if (options.heartbeat) {
      if (stopping) return;

      stopping = true;
      clearInterval(heartbeat);
      child.stdin?.end(`${name.slice(3)}\n`);
    } else {
      child.kill(name);
    }
  };

  const interrupt = () => signal('SIGINT');
  const terminate = () => signal('SIGTERM');

  if (options.heartbeat) {
    const parent = process.ppid;

    child.stdin?.on('error', () => clearInterval(heartbeat));
    child.stdin?.write(`${Buffer.from(options.input ?? '').toString('base64')}\n`);
    heartbeat = setInterval(() => {
      if (!options.detached && process.ppid !== parent) return terminate();

      if (!child.stdin?.writableNeedDrain) child.stdin?.write('\n');
    }, 500);
  }

  if (options.stream || options.heartbeat) {
    process.on('SIGINT', interrupt);
    process.on('SIGTERM', terminate);
  }

  return () => {
    clearInterval(heartbeat);
    child.stdin?.destroy();
    process.removeListener('SIGINT', interrupt);
    process.removeListener('SIGTERM', terminate);
  };
};
