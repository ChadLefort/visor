import { CREDENTIALS_FILE } from './run';
import type { ContainerRun } from './run';

// The stdin heartbeat survives Docker's missing signal forwarding, including a killed host process group.
const SUPERVISE = `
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

export const runContainerExec = (
  run: ContainerRun,
  command: 'docker' | 'devcontainer',
  prefix: string[],
  argv: string[],
  options: NonNullable<Parameters<ContainerRun>[2]> = {},
) =>
  run(
    command,
    [
      ...prefix,
      'bash',
      '-c',
      SUPERVISE,
      'managed-exec',
      options.input === undefined ? '' : CREDENTIALS_FILE,
      ...argv,
    ],
    { ...options, heartbeat: true },
  );
