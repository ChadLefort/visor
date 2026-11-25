export type Mode = { id: string; name: string };

/** Antigravity's Turbo preset: no prompts. Its ACP id has been `yolo`, and its name is Turbo. */
const isFullAccess = ({ id, name }: Mode) => id === 'yolo' || id === 'turbo' || /turbo/i.test(name);

/** What a session offers is what `session/new` lists; most permissive first, unknown ids last. */
const BY_ACCESS = ['auto_edit', 'auto', 'default'];

const rank = (mode: Mode) =>
  isFullAccess(mode)
    ? -1
    : BY_ACCESS.includes(mode.id)
      ? BY_ACCESS.indexOf(mode.id)
      : BY_ACCESS.length;

/** The chat's own pick when the session offers it, else the most permissive mode on offer. */
export const pickAccessMode = (offered: readonly Mode[], chosen: string | undefined) =>
  offered.find(({ id }) => id === chosen)?.id ??
  [...offered].sort((left, right) => rank(left) - rank(right))[0]?.id;

/** What the owner sees: Turbo is "Full access", the rest keep Antigravity's own names. */
export const accessLabel = (mode: Mode) => (isFullAccess(mode) ? 'Full access' : mode.name);

/** The modes Antigravity last offered a session, which every chat's choices come from. */
export const createOfferedModes = () => {
  let modes: Mode[] | undefined;
  const listeners = new Set<(modes: Mode[]) => void>();

  return {
    get: () => modes,
    set: (next: Mode[]) => {
      modes = next;

      for (const listener of listeners) listener(next);
    },
    /** What was known before this run, which a change then replaces. */
    restore: (saved: Mode[]) => {
      modes ??= saved;
    },
    watch: (listener: (modes: Mode[]) => void) => {
      listeners.add(listener);
    },
  };
};

export const offeredModes = createOfferedModes();
