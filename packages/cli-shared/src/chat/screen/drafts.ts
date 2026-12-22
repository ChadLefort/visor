import type { FileMention } from '@visor/shared/code/file-mentions';
import { mentionedFiles } from '@visor/shared/composer/mention-options';

export type DraftState = {
  drafts: Record<string, string>;
  stashes: Record<string, string>;
  files: Record<string, readonly FileMention[]>;
  draft: (to: string, text: string) => void;
  attach: (to: string, file: FileMention) => void;
  stash: (to: string) => void;
  unstash: (to: string) => void;
};

type SetDrafts = (change: (state: DraftState) => Partial<DraftState>) => void;

export const createDrafts = (set: SetDrafts): DraftState => ({
  drafts: {},
  stashes: {},
  files: {},
  draft: (to, text) => set(({ drafts }) => ({ drafts: { ...drafts, [to]: text } })),
  attach: (to, file) =>
    set(({ drafts, files }) => {
      const attached = mentionedFiles(drafts[to] ?? '', files[to] ?? []);
      const others = attached.filter(({ path }) => path !== file.path);

      return { files: { ...files, [to]: [...others, file] } };
    }),
  stash: (to) =>
    set(({ drafts, stashes }) => ({
      drafts: { ...drafts, [to]: stashes[to] ?? '' },
      stashes: { ...stashes, [to]: drafts[to]?.trim() ? drafts[to] : '' },
    })),
  unstash: (to) =>
    set(({ drafts, stashes }) => ({
      drafts: { ...drafts, [to]: [drafts[to], stashes[to]].filter(Boolean).join('\n\n') },
      stashes: { ...stashes, [to]: '' },
    })),
});
