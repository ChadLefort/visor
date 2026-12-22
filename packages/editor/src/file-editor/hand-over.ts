import { discardDraft, readDraft } from './drafts';
import { lineChanges } from './line-changes';
import { documentOf, reloadFile, showingSession } from './session';
import type { FileSession, TextFile } from './session';
import { bothPanes } from './twin';

export type HeldEdits = {
  text: string;
  saved: string;
  revision: string;
  anchor: number;
  head: number;
  scrollTop: number;
};

type Arrival = { edits: HeldEdits; settle: (taken: boolean) => void };

const ARRIVE_MS = 10_000;

const arriving = new Map<string, Arrival>();

const heldFile = (key: string) => {
  const session = showingSession(key);

  return session?.view
    ? { ...session, state: session.view.state, scrollTop: session.view.scrollDOM.scrollTop }
    : readDraft(key);
};

export const readEdits = (key: string): HeldEdits | undefined => {
  const held = heldFile(key);

  if (!held) return undefined;

  const { anchor, head } = held.state.selection.main;

  return {
    text: held.state.doc.toString(),
    saved: held.saved.toString(),
    revision: held.revision,
    anchor,
    head,
    scrollTop: held.scrollTop ?? 0,
  };
};

const adoptText = (session: FileSession, { text, saved, revision }: HeldEdits) => {
  const { view } = session;

  if (!view) return false;

  const next = documentOf(text);

  if (!view.state.doc.eq(session.saved)) return view.state.doc.eq(next);

  const base = documentOf(saved);

  if (next.eq(base)) return true;

  const changedOnDisk = session.revision !== revision;

  for (const pane of bothPanes(session)) {
    pane.saved = base;
    pane.revision = revision;
  }

  view.dispatch({ changes: lineChanges(view.state.doc, next) });

  for (const pane of bothPanes(session)) pane.publish({ changedOnDisk, dirty: true });

  return true;
};

const adoptEdits = (session: FileSession, edits: HeldEdits) => {
  const { view } = session;

  if (!view || !adoptText(session, edits)) return false;

  const end = view.state.doc.length;

  view.dispatch({
    selection: { anchor: Math.min(edits.anchor, end), head: Math.min(edits.head, end) },
  });
  view.scrollDOM.scrollTop = edits.scrollTop;

  return true;
};

export const takeEdits = (key: string, edits: HeldEdits) => {
  const session = showingSession(key);

  if (session?.view) return Promise.resolve(adoptEdits(session, edits));

  arriving.get(key)?.settle(false);

  const { promise, resolve } = Promise.withResolvers<boolean>();

  const settle = (taken: boolean) => {
    clearTimeout(timer);
    arriving.delete(key);
    resolve(taken);
  };

  const timer = setTimeout(() => settle(false), ARRIVE_MS);

  arriving.set(key, { edits, settle });

  return promise;
};

export const landEdits = (session: FileSession) => {
  const arrival = arriving.get(session.key);

  if (arrival) arrival.settle(adoptEdits(session, arrival.edits));
};

export const dropEdits = (key: string, text: string, disk: TextFile | undefined) => {
  const session = showingSession(key);

  if (readEdits(key)?.text !== text) return false;

  if (!session?.view) discardDraft(key);
  else if (!session.view.state.doc.eq(session.saved)) {
    if (!disk) return false;

    reloadFile(session, disk);
  }

  return true;
};
