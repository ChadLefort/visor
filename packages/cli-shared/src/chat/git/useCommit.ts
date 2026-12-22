import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import type { GitAction, GitStatus } from '@visor/shared/git/git';
import { useEffect, useRef, useState } from 'react';

import { gitActions } from '../backend/actions';
import type { Editor } from '../conversation/editor';
import { draftKeyOf, useChatStore } from '../screen/store';
import type { ChatStore } from '../screen/store';

const commitDraft = (key: string) => draftKeyOf({ key, editing: { what: 'commit' } });

export const finishCommit = (store: ChatStore, chat: string) => {
  const { draft, editing, key, pane, edit, focus } = store.getState();

  draft(commitDraft(chat), '');

  if (key !== chat || editing?.what !== 'commit') return;

  edit();

  if (pane !== 'composer') focus(pane);
};

const useGenerate = (chat: string) => {
  const { chats } = useApp();
  const { toast } = useToast();
  const store = useChatStore();
  const [generating, setGenerating] = useState(false);
  const asked = useRef<AbortController>(undefined);

  const stop = () => {
    asked.current?.abort();
    asked.current = undefined;
  };

  useEffect(() => stop, []);

  const toggle = () => {
    if (asked.current) {
      stop();

      return setGenerating(false);
    }

    const controller = new AbortController();

    asked.current = controller;
    setGenerating(true);

    gitActions(chats, chat)
      .commitMessage(controller.signal)
      .then(({ message }) => {
        if (!controller.signal.aborted) store.getState().draft(commitDraft(chat), message);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) toast(errorMessage(error), 'error');
      })
      .finally(() => {
        if (asked.current !== controller) return;

        asked.current = undefined;
        setGenerating(false);
      });
  };

  return { generating, toggle, busy: () => asked.current !== undefined };
};

type CommitOptions = {
  chat: string;
  status?: GitStatus;
  committing: boolean;
  run: (action: GitAction) => void;
};

export const useCommitEditor = ({ chat, status, committing, run }: CommitOptions): Editor => {
  const store = useChatStore();
  const { generating, toggle, busy } = useGenerate(chat);
  const staged = status?.staged.length ?? 0;

  const label = () => {
    if (committing) return 'Committing...';

    if (generating) return 'Generating a message...';

    return `Commit ${staged} staged ${staged === 1 ? 'file' : 'files'}`;
  };

  const locked = committing || generating;

  const keys = () => {
    if (committing) return [];

    if (generating) return [{ key: 'ctrl+o', label: 'Stop generating', run: toggle }];

    return [
      { key: 'ctrl+o', label: 'Generate', run: staged ? toggle : undefined },
      { key: 'ctrl+t', label: 'Model', run: () => store.getState().open('commit-model') },
    ];
  };

  return {
    label: label(),
    tip: locked ? 'The message is locked until then.' : 'The first line is its subject.',
    placeholder: 'Commit message',
    verb: 'Commit',
    locked,
    keys: keys(),
    save: (message) => {
      if (!committing && !busy()) run({ kind: 'commit', message });

      return false;
    },
  };
};
