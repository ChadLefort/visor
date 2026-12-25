import { useMutation } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { placeRequest } from '@visor/shared/chats/chat-place';
import { NO_MODEL_ACCOUNT } from '@visor/shared/models/model-availability';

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
import { useDraftLinks } from './useDraftLinks';
import { usePlaceTrouble } from './usePlaceTrouble';
import { useRunsIn } from './useRunsIn';
import { useStartAgent } from './useStartAgent';
import { whereHere } from './where';

type Opening = {
  message: ReturnType<Outgoing['take']>;
  shown: string;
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

export const useNewChat = (launch: ChatPlace) => {
  const { toast } = useToast();
  const store = useChatStore();
  const startPlace = useStartPlace(launch);
  const { where, runsIn, links, trouble } = startPlace;
  const { agent, settings, signedOut, chosen, choose } = useStartAgent(true);
  const start = useStart();

  const taken = (take: Outgoing['take']) => {
    try {
      return take();
    } catch (error) {
      toast(errorMessage(error), 'error');

      return undefined;
    }
  };

  return {
    ...startPlace,
    agent,
    settings,
    signedOut,
    choose,
    starting: start.isPending ? start.variables : undefined,
    start: (text: string) => {
      const { setup, attachments, changeSetup, open } = store.getState();

      if (trouble) {
        toast(trouble, 'info');
        open('where');

        return false;
      }

      if (signedOut) {
        toast(NO_MODEL_ACCOUNT, 'info');
        open('login');

        return false;
      }

      const { take, giveBack } = outgoing(store, NEW_CHAT_DRAFT, { text });
      const message = taken(take);

      if (!message) return false;

      start.mutate({
        message,
        shown: text || attachmentNames(attachments[NEW_CHAT_DRAFT] ?? []),
        request: {
          ...placeRequest(where.project, where.place),
          vm: runsIn.request,
          ...links.request(),
          ...(chosen ? { agent: chosen } : {}),
        },
        giveBack: () => {
          bringSetup(store, setup);
          giveBack();
        },
      });
      changeSetup(({ where: kept, vm }) => (hasStash(store.getState()) ? { where: kept, vm } : {}));

      return true;
    },
  };
};

export type NewChat = ReturnType<typeof useNewChat>;
