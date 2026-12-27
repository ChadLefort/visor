import type { WslProblemCode } from '../wsl/problem';
import type { SetupAction } from './actions';

export type ProblemCode = Exclude<WslProblemCode, 'virtualization-off'> | 'stopped' | 'unexpected';

type Problem = {
  heading: string;
  advice: string;
  fix?: { action: SetupAction['action']; label: string };
  retry?: string;
};

const SETTINGS_KEPT = 'Your chats and settings are not touched.';

export const PROBLEMS: Record<ProblemCode, (distro: string) => Problem> = {
  'wsl-failed': () => ({
    heading: 'WSL didn’t answer',
    advice:
      'Restart your PC, then try again. If it keeps happening, run wsl --status in a terminal.',
  }),
  'wsl-outdated': (distro) => ({
    heading: 'WSL needs an update',
    advice: `${distro} can’t start on the version of WSL this PC has. Updating it stops every distro that is running, so save your work in them first.`,
    fix: { action: 'update-wsl', label: 'Update WSL' },
  }),
  'wsl-update-failed': () => ({
    heading: 'WSL didn’t update',
    advice:
      'Check your internet connection and try again, or run wsl --update in a terminal opened as administrator.',
  }),
  'distro-failed': (distro) => ({
    heading: `${distro} didn’t start`,
    advice: `Open ${distro} from the Start menu to see what it says, then try again.`,
  }),
  'unsupported-distro': (distro) => ({
    heading: `Visor can’t run in ${distro}`,
    advice:
      'Visor needs a distro with glibc on an x64 or ARM64 processor, such as Ubuntu, Debian or Fedora.',
  }),
  'tools-missing': (distro) => ({
    heading: `${distro} is missing something`,
    advice: `Visor needs git, tar and gzip there. Install what is missing in ${distro}, then try again.`,
  }),
  'ubuntu-failed': () => ({
    heading: 'Ubuntu wasn’t installed',
    advice:
      'Check your internet connection and free disk space, then try again. You can also install Ubuntu from the Microsoft Store.',
  }),
  'upgrade-failed': (distro) => ({
    heading: `${distro} is still on WSL 1`,
    advice: 'Close anything that is using it and check your free disk space, then try again.',
  }),
  'user-failed': (distro) => ({
    heading: `${distro} didn’t make that user`,
    advice: 'Try again with another name.',
  }),
  'avahi-failed': (distro) => ({
    heading: 'Avahi wasn’t installed',
    advice: `Visor announces its name on your network with Avahi. Check your internet connection and try again, or install avahi-utils in ${distro} yourself.`,
  }),
  'network-failed': () => ({
    heading: 'WSL isn’t on your network',
    advice:
      'Windows kept it on a network of its own. Visor still works on this PC. Run wsl --update in a terminal, then try again from Settings, Instances.',
    retry: 'Open Visor',
  }),
  offline: () => ({
    heading: 'Visor can’t reach GitHub',
    advice:
      'Visor for Linux is downloaded from there. Check your internet connection, then try again.',
  }),
  'download-failed': () => ({
    heading: 'The download stopped',
    advice: 'Check your internet connection and free disk space, then try again.',
  }),
  'wrong-download': () => ({
    heading: 'The download isn’t right',
    advice:
      'It doesn’t match the checksum this app came with, so Visor threw it away and installed nothing. Try again, on another network if you can.',
  }),
  'unpack-failed': (distro) => ({
    heading: `Visor couldn’t be unpacked in ${distro}`,
    advice: `Check the free disk space in ${distro} and on this PC, then try again.`,
  }),
  unreachable: (distro) => ({
    heading: 'Windows can’t reach Visor',
    advice: `Visor started in ${distro}, but Windows can’t connect to it. If your .wslconfig turns off localhostForwarding, turn it back on, run wsl --shutdown and try again.`,
  }),
  'stop-failed': () => ({
    heading: 'Visor didn’t stop',
    advice:
      'It is still running where it was, and so are your agents. Try again, or close this window to go back to it.',
  }),
  'newer-backend': (distro) => ({
    heading: 'A newer Visor is already running',
    advice: `The Visor in ${distro} is newer than this app. Install the new Visor for Windows, then open it again.`,
    fix: { action: 'get-update', label: 'Get the update' },
  }),
  refused: (distro) => ({
    heading: 'Visor couldn’t open this profile',
    advice: `The Visor in ${distro} wouldn’t start with the data in ~/.config/visor. ${SETTINGS_KEPT}`,
  }),
  'start-failed': (distro) => ({
    heading: `Visor couldn’t start in ${distro}`,
    advice: `If Visor is also running in another distro, stop it there first, because both use the same port. Otherwise, look in ~/.config/visor/backend.log in ${distro}. ${SETTINGS_KEPT}`,
  }),
  'no-claim': (distro) => ({
    heading: 'Automatic sign-in is off',
    advice: `Visor is running in ${distro}, but it didn’t let this app sign in. Try again, or open it in your browser and use your owner password.`,
  }),
  stopped: (distro) => ({
    heading: `Visor stopped in ${distro}`,
    advice: 'WSL shut the distro down. Agents that were working carry on when Visor starts again.',
    retry: 'Start it again',
  }),
  unexpected: () => ({
    heading: 'Something went wrong',
    advice: 'Try again. If it keeps happening, restart your PC.',
  }),
};
