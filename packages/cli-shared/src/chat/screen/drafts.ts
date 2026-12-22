import type { FileMention } from '@visor/shared/code/file-mentions';
import { mentionedFiles } from '@visor/shared/composer/mention-options';

import { isShell } from '../composer/shell-mode';
import { joinAttachments, NO_ATTACHMENTS } from '../images/attachments';
import type { Attachment } from '../images/attachments';

export type ByChat<Value> = Record<string, Value>;

export type Drafts = {
  drafts: ByChat<string>;
  stashes: ByChat<string>;
  files: ByChat<readonly FileMention[]>;
  attachments: ByChat<readonly Attachment[]>;
  stashedAttachments: ByChat<readonly Attachment[]>;
};

type Unsent = {
  text: string;
  content: string;
  attachments: readonly Attachment[];
  requestId: string;
};

export type Uploading = { id: string; name: string };

type Pasted = { text: string; at: number; paths: readonly string[] };

export type DraftState = Drafts & {
  unsent: Partial<ByChat<Unsent>>;
  keepUnsent: (to: string, message?: Unsent) => void;
  dropAnswers: (chat: string, open?: string) => void;
  draft: (to: string, text: string) => void;
  attach: (to: string, file: FileMention) => void;
  changeAttachments: (
    to: string,
    change: (attachments: readonly Attachment[]) => readonly Attachment[],
  ) => void;
  uploading: ByChat<readonly Uploading[]>;
  changeUploading: (
    to: string,
    change: (uploading: readonly Uploading[]) => readonly Uploading[],
  ) => void;
  pasted: Partial<ByChat<Pasted>>;
  keepPasted: (to: string, pasted?: Pasted) => void;
  clearDraft: (to: string) => void;
  stash: (to: string) => void;
  unstash: (to: string) => void;
  restoreDrafts: (kept: Drafts) => void;
};

type SetDrafts = (change: (state: DraftState) => Partial<DraftState>) => void;

export const joinDrafts = (...texts: readonly (string | undefined)[]) =>
  texts.filter(Boolean).join('\n\n');

export const attachmentsWith = (text: string, attachments = NO_ATTACHMENTS) =>
  isShell(text) ? NO_ATTACHMENTS : attachments;

export const boxFilled = (
  { drafts, attachments }: Pick<Drafts, 'drafts' | 'attachments'>,
  to: string,
) => Boolean(drafts[to] || attachments[to]?.length);

export const pastedIn = ({ drafts, pasted }: Pick<DraftState, 'drafts' | 'pasted'>, to: string) => {
  const draft = drafts[to] ?? '';
  const last = pasted[to];

  if (!last || isShell(draft) || !draft.startsWith(last.text, last.at)) return undefined;

  const before = draft.slice(0, last.at);
  const after = draft.slice(last.at + last.text.length);
  const whole = /\s$/.test(last.text) || /^(?:\s|$)/.test(after);

  return whole ? { ...last, rest: before + after } : undefined;
};

const answersIn = (chat: string) => `${chat}/answer/`;

export const answerKey = (chat: string, question: string) => answersIn(chat) + question;

export const mergedByChat = <Value>(
  first: ByChat<Value>,
  second: ByChat<Value>,
  join: (one: Value, two: Value) => Value,
): ByChat<Value> => {
  const both = Object.entries(second).map(([key, value]) => {
    const before = first[key];

    return [key, before === undefined ? value : join(before, value)] as const;
  });

  return { ...first, ...Object.fromEntries(both) };
};

const joinTexts = (one: string, two: string) => (one === two ? one : joinDrafts(one, two));

const joinLists = <Item>(one: readonly Item[], two: readonly Item[]) => [...one, ...two];

const createStash = (set: SetDrafts): Pick<DraftState, 'stash' | 'unstash'> => ({
  stash: (to) =>
    set(({ drafts, stashes, attachments, stashedAttachments }) => ({
      drafts: { ...drafts, [to]: stashes[to] ?? '' },
      stashes: { ...stashes, [to]: drafts[to]?.trim() ? drafts[to] : '' },
      attachments: { ...attachments, [to]: stashedAttachments[to] ?? NO_ATTACHMENTS },
      stashedAttachments: { ...stashedAttachments, [to]: attachments[to] ?? NO_ATTACHMENTS },
    })),
  unstash: (to) =>
    set(({ drafts, stashes, attachments, stashedAttachments }) => ({
      drafts: { ...drafts, [to]: joinDrafts(drafts[to], stashes[to]) },
      stashes: { ...stashes, [to]: '' },
      attachments: {
        ...attachments,
        [to]: joinAttachments(
          attachments[to] ?? NO_ATTACHMENTS,
          stashedAttachments[to] ?? NO_ATTACHMENTS,
        ),
      },
      stashedAttachments: { ...stashedAttachments, [to]: NO_ATTACHMENTS },
    })),
});

type AttachingState = Pick<
  DraftState,
  'changeAttachments' | 'uploading' | 'changeUploading' | 'pasted' | 'keepPasted'
>;

const createAttaching = (set: SetDrafts): AttachingState => ({
  changeAttachments: (to, change) =>
    set(({ attachments }) => ({
      attachments: {
        ...attachments,
        [to]: joinAttachments(change(attachments[to] ?? NO_ATTACHMENTS)),
      },
    })),
  uploading: {},
  changeUploading: (to, change) =>
    set(({ uploading }) => ({ uploading: { ...uploading, [to]: change(uploading[to] ?? []) } })),
  pasted: {},
  keepPasted: (to, last) => set(({ pasted }) => ({ pasted: { ...pasted, [to]: last } })),
});

export const createDrafts = (set: SetDrafts): DraftState => ({
  drafts: {},
  stashes: {},
  files: {},
  attachments: {},
  stashedAttachments: {},
  unsent: {},
  draft: (to, text) =>
    set(({ drafts, unsent }) => ({
      drafts: { ...drafts, [to]: text },
      unsent: text && text !== unsent[to]?.text ? { ...unsent, [to]: undefined } : unsent,
    })),
  keepUnsent: (to, message) => set(({ unsent }) => ({ unsent: { ...unsent, [to]: message } })),
  dropAnswers: (chat, open) =>
    set(({ drafts }) => ({
      drafts: Object.fromEntries(
        Object.entries(drafts).filter(([key]) => key === open || !key.startsWith(answersIn(chat))),
      ),
    })),
  attach: (to, file) =>
    set(({ drafts, stashes, files }) => {
      const written = joinDrafts(drafts[to], stashes[to]);

      const others = mentionedFiles(written, files[to] ?? []).filter(
        ({ path }) => path !== file.path,
      );

      return { files: { ...files, [to]: [...others, file] } };
    }),
  ...createAttaching(set),
  clearDraft: (to) =>
    set(({ drafts, attachments, unsent }) => ({
      drafts: { ...drafts, [to]: '' },
      attachments: { ...attachments, [to]: NO_ATTACHMENTS },
      unsent: { ...unsent, [to]: undefined },
    })),
  ...createStash(set),
  restoreDrafts: (kept) =>
    set(({ drafts, stashes, files, attachments, stashedAttachments }) => ({
      drafts: mergedByChat(drafts, kept.drafts, joinTexts),
      stashes: mergedByChat(stashes, kept.stashes, joinTexts),
      files: mergedByChat(files, kept.files, joinLists),
      attachments: mergedByChat(attachments, kept.attachments, joinAttachments),
      stashedAttachments: mergedByChat(
        stashedAttachments,
        kept.stashedAttachments,
        joinAttachments,
      ),
    })),
});
