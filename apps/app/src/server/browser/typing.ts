import * as z from 'zod/mini';

import { IN_FRAME } from './aim';
import { CommandFailed, ConnectionClosed, evaluate, parseReply } from './cdp';
import type { Cdp } from './cdp';
import { BACKSPACE, strike, typesText } from './input';
import type { Stroke } from './input';
import { browserWorld, frame, sameDocument } from './page';
import type { PageFrame } from './page';
import { refused } from './refusal';

const SECRET_HINTS = ['current-password', 'new-password', 'webauthn'];

export const HOLDS_SECRET = `((field) => field.type === 'password' ||
  (field.getAttribute?.('autocomplete') || '').toLowerCase().split(/\\s+/)
    .some((word) => ${JSON.stringify(SECRET_HINTS)}.includes(word)))`;

// oxlint-disable-next-line visor/comments -- what a script can and can't see of a closed shadow root
/**
 * Says what the next key would go into. A closed shadow root hides its fields from every script but
 * one that starts inside it, so an element that could have one is handed back to be looked into.
 */
const FOCUSED = `function() {
  const own = [];
  for (let root = this.getRootNode(); root.host; root = root.host.getRootNode()) own.push(root);
  let at = document.activeElement;
  for (;;) {
    const root = at?.shadowRoot ?? own.find((each) => each.host === at);
    if (!root?.activeElement) break;
    at = root.activeElement;
  }
  if (!at || at === document.body) return 'clear';
  if (${IN_FRAME}.includes(at.localName)) return 'frame';
  if (${HOLDS_SECRET}(at)) return 'secret';
  const plain = ['input', 'textarea', 'select', 'button', 'a'].includes(at.localName);
  return plain || at.shadowRoot || at.isContentEditable ? 'clear' : at;
}`;

const FocusedSchema = z.object({
  result: z.object({ value: z.optional(z.unknown()), objectId: z.optional(z.string()) }),
});

const HIDDEN_SECRET = new RegExp(
  `"type","password"|"autocomplete","[^"]*(?:${SECRET_HINTS.join('|')})`,
  'i',
);

export type Typing = { cdp: Cdp; current: PageFrame; objectId?: string };

const focused = async ({ cdp, current, objectId }: Typing) => {
  const { result } = parseReply(
    FocusedSchema,
    objectId === undefined
      ? await cdp.send('Runtime.evaluate', {
          expression: `(${FOCUSED}).call(document)`,
          contextId: await browserWorld(cdp, current.id),
        })
      : await cdp.send('Runtime.callFunctionOn', { objectId, functionDeclaration: FOCUSED }),
  );

  if (result.objectId === undefined) return result.value;

  const inside = await cdp.send('DOM.describeNode', {
    objectId: result.objectId,
    depth: -1,
    pierce: true,
  });

  return HIDDEN_SECRET.test(JSON.stringify(inside)) ? 'secret' : 'clear';
};

const stops = async (into: Typing, types: boolean) => {
  if (!sameDocument(into.current, await frame(into.cdp))) return 'moved';

  const at = await focused(into).catch((error: unknown) => {
    if (error instanceof CommandFailed) return 'moved';

    throw error;
  });

  if (at === 'secret') return types ? at : undefined;

  return at === 'frame' || at === 'moved' ? at : undefined;
};

const FRAME = 'new Promise((done) => { setTimeout(done, 100); requestAnimationFrame(done); })';

const drawn = async ({ cdp, current }: Typing) => {
  try {
    await evaluate(cdp.send, {
      expression: FRAME,
      contextId: await browserWorld(cdp, current.id),
      awaitPromise: true,
    });
  } catch (error) {
    if (!(error instanceof CommandFailed)) throw error;
  }
};

const strikeAll = async (into: Typing, strokes: readonly Stroke[]) => {
  for (const [at, stroke] of strokes.entries()) {
    const stopped = await stops(into, typesText(stroke));

    if (stopped && !at) return refused(stopped);

    if (stopped) {
      const pressed = strokes.slice(0, at).map(({ part }) => part);

      return refused(
        stopped === 'moved' ? 'moved-on' : stopped,
        ` It pressed ${pressed.join(' ')} first.`,
      );
    }

    await strike(into.cdp, stroke);
    // oxlint-disable-next-line visor/comments -- editors read the selection on the next frame
    // Editors read where the cursor went on the next frame.
    await drawn(into);
  }

  return undefined;
};

export const pressKeys = async (into: Typing, strokes: readonly Stroke[]) => {
  try {
    return await strikeAll(into, strokes);
  } catch (error) {
    // oxlint-disable-next-line visor/comments -- a popup closes itself on the key that answers it
    // A key can close the page it goes to, like a sign-in popup.
    if (error instanceof ConnectionClosed) return undefined;

    throw error;
  }
};

export const insertText = async (into: Typing, text: string) => {
  await drawn(into);

  if (!text) return pressKeys(into, BACKSPACE);

  const stopped = await stops(into, true);

  if (stopped) return refused(stopped);

  await into.cdp.send('Input.insertText', { text });

  return undefined;
};
