import {
  RexActionResultSchema,
  RexBlockIdSchema,
  RexSessionIdSchema,
  RexSessionsSchema,
  RexWindowIdSchema,
} from '@visor/shared/rex/rex';
import type { RexActionResult, RexSessions } from '@visor/shared/rex/rex';

const UNPRINTABLE = /[\p{Cc}\p{Cf}]/gu;

export const printable = (text: string, max: number) =>
  Array.from(text.replace(UNPRINTABLE, '')).slice(0, max).join('').trim();

const LABEL = 128;
const MAX_KEYS = 64;
const MAX_KEY_STEPS = 8;
const MAX_POPUPS = 32;

const isSession = (id: string) => RexSessionIdSchema.safeParse(id).success;

export const isBlock = (id: string | null) => RexBlockIdSchema.safeParse(id).success;

const block = (id: string | null) => (id !== null && isBlock(id) ? id : null);

const isWindow = (id: string | null) => RexWindowIdSchema.safeParse(id).success;

const UNAVAILABLE: RexSessions = { available: false, sessions: [], keys: {}, popups: [] };

// oxlint-disable-next-line visor/comments
// Pane chat matches this machine's transcripts, so it would read a pane elsewhere as one here.
export const hostSessions = (read: RexSessions): RexSessions => {
  const answer = RexSessionsSchema.safeParse({
    ...read,
    sessions: read.sessions
      .filter((session) => isSession(session.id))
      .map((session) => ({
        ...session,
        label: printable(session.label, LABEL),
        active: isWindow(session.active) ? session.active : null,
        windows: session.windows
          .filter((window) => isWindow(window.id))
          .map((window) => ({
            ...window,
            label: printable(window.label, LABEL),
            focused: block(window.focused),
            zoomed: block(window.zoomed),
            panes: window.panes
              .filter((pane) => isBlock(pane.id))
              .map((pane) => ({
                ...pane,
                label: printable(pane.label, LABEL),
                program: printable(pane.program, LABEL),
                chatHarness: null,
              })),
          })),
      })),
    keys: Object.fromEntries(
      Object.entries(read.keys)
        .slice(0, MAX_KEYS)
        .map(([action, keys]) => [
          printable(action, LABEL),
          keys.slice(0, MAX_KEY_STEPS).map((key) => printable(key, LABEL)),
        ]),
    ),
    popups: read.popups.slice(0, MAX_POPUPS).map((popup) => printable(popup, LABEL)),
  });

  return answer.success ? answer.data : UNAVAILABLE;
};

export const hostResult = (result: RexActionResult): RexActionResult => {
  const answer = RexActionResultSchema.safeParse(result);

  return answer.success ? answer.data : { focus: null };
};
