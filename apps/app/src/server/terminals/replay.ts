// Enough scrollback to redraw a reopened panel without keeping a whole session in memory.
const REPLAY_BYTES = 256 * 1024;

const ESCAPE = '\u001b';
const LONGEST_STRING = 4096;

// oxlint-disable-next-line visor/comments -- ESC c resets a terminal, CSI ? … h/l sets private modes, CSI >, < and = … u is the Kitty keyboard protocol
const MODE_CHANGE = new RegExp(
  `${ESCAPE}(?:c|\\[(?:\\?([\\d;]+)([hl])|([<=>])(\\d*)(?:;(\\d+))?u))`,
  'g',
);

const UNFINISHED = new RegExp(`^(?:\\[[ -?]*|[\\]PX^_][^\\u0007]{0,${LONGEST_STRING}})?$`);

const cutSequence = (text: string) => {
  const at = text.lastIndexOf(ESCAPE);

  return at !== -1 && UNFINISHED.test(text.slice(at + 1)) ? text.slice(at) : '';
};

const createModes = () => {
  const privateModes = new Map<string, string>();
  const keyboard: number[] = [];

  const changeKeyboard = (action: string, value: number | undefined, how: string | undefined) => {
    if (action === '<') {
      keyboard.splice(Math.max(0, keyboard.length - (value ?? 1)));

      return;
    }

    const held = action === '=' ? (keyboard.pop() ?? 0) : 0;
    const flags = value ?? 0;

    if (how === '2') keyboard.push(held | flags);
    else if (how === '3') keyboard.push(held & ~flags);
    else keyboard.push(flags);
  };

  return {
    follow: (text: string) => {
      for (const [, modes, state, action, value, how] of text.matchAll(MODE_CHANGE)) {
        if (modes && state) {
          for (const mode of modes.split(';').filter(Boolean)) {
            privateModes.delete(mode);
            privateModes.set(mode, state);
          }
        } else if (action) changeKeyboard(action, value ? Number(value) : undefined, how);
        else {
          privateModes.clear();
          keyboard.length = 0;
        }
      }
    },
    sequences: () =>
      [
        ...[...privateModes].map(([mode, state]) => `${ESCAPE}[?${mode}${state}`),
        ...keyboard.map((flags) => `${ESCAPE}[>${flags}u`),
      ].join(''),
  };
};

/** A terminal's latest output, led by the modes the program set in what no longer fits. */
export const createReplay = () => {
  const pieces: string[] = [];
  const modes = createModes();
  let length = 0;
  let cut = '';

  return {
    add: (text: string) => {
      pieces.push(text);
      length += text.length;

      while (length > REPLAY_BYTES && pieces.length > 1) {
        const dropped = pieces.shift() ?? '';

        length -= dropped.length;
        modes.follow(cut + dropped);
        cut = cutSequence(cut + dropped);
      }
    },
    text: () => [modes.sequences(), cut, ...pieces].join(''),
  };
};
