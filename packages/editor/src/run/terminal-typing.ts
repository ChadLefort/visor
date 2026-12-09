import { OkSchema } from '@visor/shared/responses';
import { terminalInputPath } from '@visor/shared/terminal/terminals';
import { errorText, post } from '@visor/ui/api';

type CodeTerminal = {
  id: string;
  open: () => boolean;
  reveal: () => void;
};

type Waiting = { command: string; say: (text: string) => void };

let terminal: CodeTerminal | undefined;
let opened = false;
let waiting: Waiting[] = [];

// Ctrl-U first, so whatever was left half typed at the prompt isn't run along with this.
const send = ({ command, say }: Waiting) => {
  if (!terminal) return;

  post(terminalInputPath(terminal.id), OkSchema, { data: `\u0015${command}\r` }).catch(
    (error: unknown) => say(errorText(error)),
  );
};

export const connectCodeTerminal = (next: CodeTerminal) => {
  terminal = next;

  return () => {
    terminal = undefined;
    opened = false;
    waiting = [];
  };
};

export const terminalOpened = () => {
  opened = true;

  for (const item of waiting) send(item);

  waiting = [];
};

export const terminalClosed = () => {
  opened = false;
};

export const typeInTerminal = (command: string, say: (text: string) => void) => {
  if (!terminal) return false;

  terminal.reveal();

  if (opened || terminal.open()) send({ command, say });
  else waiting.push({ command, say });

  return true;
};
