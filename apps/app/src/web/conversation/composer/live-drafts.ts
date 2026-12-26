import type { FileMention } from '@visor/shared/code/file-mentions';
import type { UploadedFile } from '@visor/shared/composer/uploads';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import type { SetStateAction } from 'react';
import { createStore, useStore } from 'zustand';

export type Draft = {
  content: string;
  images: ImageAttachment[];
  files: UploadedFile[];
  fileMentions: FileMention[];
};

type ShellMode = 'shared' | 'private' | null;

type LiveDraft = { draft: Draft; shellMode: ShellMode };

export const EMPTY: Draft = { content: '', images: [], files: [], fileMentions: [] };

const UNTOUCHED: LiveDraft = { draft: EMPTY, shellMode: null };

// oxlint-disable-next-line visor/comments -- the composer unmounts when its chat or pane closes
const live = createStore<Record<string, LiveDraft>>()(() => ({}));

export const useLiveDraft = (key: string) => {
  const { draft, shellMode } = useStore(live, (drafts) => drafts[key]) ?? UNTOUCHED;

  const update = (change: (current: LiveDraft) => Partial<LiveDraft>) =>
    live.setState((drafts) => {
      const current = drafts[key] ?? UNTOUCHED;

      return { [key]: { ...current, ...change(current) } };
    });

  return {
    draft,
    shellMode,
    setDraft: (next: SetStateAction<Draft>) =>
      update((current) => ({ draft: typeof next === 'function' ? next(current.draft) : next })),
    setShellMode: (mode: ShellMode) => update(() => ({ shellMode: mode })),
  };
};

export const dropLiveDrafts = () => live.setState({}, true);
