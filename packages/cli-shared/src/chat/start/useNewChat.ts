import { useMutation } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { placeRequest } from '@visor/shared/chats/chat-place';
import type { StartVm } from '@visor/shared/chats/chats';
import { NO_MODEL_ACCOUNT } from '@visor/shared/models/model-availability';
import type { AgentSettings } from '@visor/shared/models/model-options';
import { useState } from 'react';

import { startChat } from '../backend/actions';
import { useProjects } from '../backend/live';
import { attachmentNames } from '../drafts/attachments';
import { boxFilled } from '../drafts/drafts';
import { movedTo } from '../drafts/setup';
import type { Where } from '../drafts/setup';
import { bringSetup, hasStash } from '../screen/bring-setup';
import { enterChat, startedNotice } from '../screen/enter-chat';
import { outgoing } from '../screen/outgoing';
import type { Outgoing } from '../screen/outgoing';
import { NEW_CHAT_DRAFT, useChat, useChatStore } from '../screen/store';
import type { ChatPlace } from '../sidebar/place';
import { useStartQuestion } from '../start-question/useStartQuestion';
import { useDraftLinks } from './useDraftLinks';
import { usePlaceTrouble } from './usePlaceTrouble';
import { useRunsIn } from './useRunsIn';
import { useStartAgent } from './useStartAgent';
import { whereHere } from './where';

type Opening = {
  message: ReturnType<Outgoing['take']>;
  request: Omit<Parameters<typeof startChat>[1], 'content'>;
  giveBack: () => void;
};

const useStartPlace = (launch: ChatPlace) => {
  const projects = useProjects();
  const setup = useChat((state) => state.setup);
  const changeSetup = useChat((state) => state.changeSetup);
  const { project: kept, place } = setup.where ?? whereHere(launch);
  const home = projects.find(({ path }) => path === launch.repository);
  const picked = kept && (projects.find(({ path }) => path === kept.path) ?? kept);
  const where = { project: picked, place };
  const project = picked ?? home;
  const runsIn = useRunsIn(where);
  const goTo = (next: Where) => changeSetup((current) => movedTo(current, next));

  return {
    home,
    where,
    goTo,
    runsIn,
    links: useDraftLinks(picked?.path),
    trouble: usePlaceTrouble(setup),
    toWorktree: project && (() => goTo({ project, place: { kind: 'worktree' } })),
    toFolder: () =>
      goTo(
        project && project.path !== home?.path
          ? { project, place: { kind: 'folder' } }
          : whereHere(launch),
      ),
  };
};

const useStart = () => {
  const { chats } = useApp();
  const { toast } = useToast();
  const store = useChatStore();

  return useMutation({
    mutationFn: ({ message: { content, fileMentions, images }, request }: Opening) =>
      startChat(chats, {
        content,
        fileMentions,
        images,
        ...request,
        readMentions: true,
      }),
    onSuccess: ({ key }) => {
      if (!enterChat(store, { to: key })) toast(startedNotice('chat'), 'info');

      const state = store.getState();

      if (!boxFilled(state, NEW_CHAT_DRAFT)) state.unstash(NEW_CHAT_DRAFT);
    },
    onError: (error, { giveBack }) => {
      giveBack();
      toast(errorMessage(error), 'error');
    },
  });
};

const useSendFirst = (
  { where, links }: ReturnType<typeof useStartPlace>,
  chosen?: AgentSettings,
) => {
  const { toast } = useToast();
  const store = useChatStore();
  const { mutate, isPending } = useStart();

  const taken = (take: Outgoing['take']) => {
    try {
      return take();
    } catch (error) {
      toast(errorMessage(error), 'error');

      return undefined;
    }
  };

  const send = (text: string, vm: StartVm) => {
    const { setup, changeSetup, draft } = store.getState();
    const { take, giveBack } = outgoing(store, NEW_CHAT_DRAFT, { text });
    const message = taken(take);

    if (!message) return;

    draft(NEW_CHAT_DRAFT, '');
    mutate({
      message,
      request: {
        ...placeRequest(where.project, where.place),
        vm,
        ...links.request(),
        ...(chosen ? { agent: chosen } : {}),
      },
      giveBack: () => {
        bringSetup(store, setup);
        giveBack();
      },
    });
    changeSetup(({ where: kept, vm: picked }) =>
      hasStash(store.getState()) ? { where: kept, vm: picked } : {},
    );
  };

  return { send, isSending: isPending };
};

export const useNewChat = (launch: ChatPlace) => {
  const { toast } = useToast();
  const store = useChatStore();
  const startPlace = useStartPlace(launch);
  const { where, trouble } = startPlace;
  const { agent, settings, signedOut, chosen, choose } = useStartAgent(true);
  const { send, isSending } = useSendFirst(startPlace, chosen);
  const [shown, setShown] = useState('');

  const { ask, isAsking, question } = useStartQuestion(NEW_CHAT_DRAFT, (isOpen) =>
    store.getState().open(isOpen ? 'start-question' : undefined),
  );

  return {
    ...startPlace,
    agent,
    settings,
    signedOut,
    choose,
    question,
    starting: isSending || isAsking ? shown : undefined,
    start: (text: string) => {
      const { setup, attachments, open } = store.getState();

      if (trouble) {
        toast(trouble, 'info');
        open('where');
      } else if (signedOut) {
        toast(NO_MODEL_ACCOUNT, 'info');
        open('login');
      } else {
        setShown(text || attachmentNames(attachments[NEW_CHAT_DRAFT] ?? []));
        ask({
          place: placeRequest(where.project, where.place),
          picked: setup.vm,
          start: (vm) => send(text, vm),
        });
      }

      return false;
    },
  };
};

export type NewChat = ReturnType<typeof useNewChat>;
