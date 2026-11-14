import { OkSchema } from '@visor/shared/responses';
import { errorText, post } from '@visor/ui/api';

type CodeTerminal = {
  id: string;
  /** Whether the shell is there now, as it is under the docked panel. */
  open: () => boolean;
  /** Puts the terminal where it can be seen, which opens the shell if it wasn't. */
  reveal: () => void;
};

type Waiting = { command: string; say: (text: string) => void };

let terminal: CodeTerminal | undefined;
let opened = false;
let waiting: Waiting[] = [];

// Ctrl-U first, so whatever was left half typed at the prompt isn't run along with this.
const send = ({ command, say }: Waiting) => {
  if (!terminal) return;

  post(`/api/terminals/${encodeURIComponent(terminal.id)}/input`, OkSchema, {
    data: `\u0015${command}\r`,
  }).catch((failure: unknown) => say(errorText(failure)));
};

/** The Code view says which terminal is its own, since the editor's session is outside React. */
export const connectCodeTerminal = (next: CodeTerminal) => {
  terminal = next;

  return () => {
    terminal = undefined;
    opened = false;
    waiting = [];
  };
};

/** The shell's been opened by the view showing it, so what was asked for meanwhile can go. */
export const terminalOpened = () => {
  opened = true;

  for (const item of waiting) send(item);

  waiting = [];
};

export const terminalClosed = () => {
  opened = false;
};

/**
 * Types a command for the owner to see, as though they'd typed it, so it's plain what ran and how to
 * run it again. Only ever from a key they pressed or a task they picked. False if there's no terminal.
 */
export const typeInTerminal = (command: string, say: (text: string) => void) => {
  if (!terminal) return false;

  terminal.reveal();

  if (opened || terminal.open()) send({ command, say });
  else waiting.push({ command, say });

  return true;
};
