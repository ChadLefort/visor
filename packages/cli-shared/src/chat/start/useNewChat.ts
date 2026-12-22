import { useMutation } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { placeRequest } from '@visor/shared/chats/chat-place';
import type { FileMention } from '@visor/shared/code/file-mentions';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import { useState } from 'react';

import { startChat } from '../backend/actions';
import { useProjects } from '../backend/live';
import { imageCount } from '../images/draft-image';
import { outgoing } from '../screen/outgoing';
import type { Outgoing } from '../screen/outgoing';
import { NEW_CHAT_DRAFT, useChatStore } from '../screen/store';
import type { ChatPlace } from './place';
import { useDraftLinks } from './useDraftLinks';
import { useRunsIn } from './useRunsIn';
import { useStartAgent } from './useStartAgent';
import { whereHere } from './where';
import type { Where } from './where';

type Opening = {
  content: string;
  files: FileMention[];
  images: ImageAttachment[];
  giveBack: Outgoing['giveBack'];
};

const shownOf = ({ content, images }: Opening) => content || imageCount(images.length);

const useStartPlace = (place: ChatPlace) => {
  const projects = useProjects();
  const [where, setWhere] = useState<Where>(() => whereHere(place));
  const links = useDraftLinks(where.project?.path);
  const runsIn = useRunsIn(where);
  const home = projects.find(({ path }) => path === place.repository);
  const project = where.project ?? home;

  const goTo = (next: Where) => {
    setWhere(next);
    runsIn.reset();
    links.follow(next.place.kind === 'existing' ? next.place.worktree : undefined);
  };

  return {
    home,
    where,
    goTo,
    links,
    runsIn,
    toWorktree: project && (() => goTo({ project, place: { kind: 'worktree' } })),
    toFolder: () =>
      goTo(
        project && project.path !== home?.path
          ? { project, place: { kind: 'folder' } }
          : whereHere(place),
      ),
  };
};

export const useNewChat = (place: ChatPlace) => {
  const { chats } = useApp();
  const { toast } = useToast();
  const store = useChatStore();
  const startPlace = useStartPlace(place);
  const { where, links, runsIn } = startPlace;
  const { agent, settings, chosen, choose } = useStartAgent();

  const start = useMutation({
    mutationFn: ({ content, files, images }: Opening) =>
      startChat(chats, {
        content,
        fileMentions: files,
        images,
        ...placeRequest(where.project, where.place),
        vm: runsIn.picked,
        ...links.request(),
        readMentions: true,
        ...(chosen ? { agent: chosen } : {}),
      }),
    onSuccess: ({ key }) => {
      const { openChat, unstash } = store.getState();

      unstash(NEW_CHAT_DRAFT);
      openChat(key);
    },
    onError: (error, { giveBack }) => {
      giveBack();
      toast(errorMessage(error), 'error');
    },
  });

  return {
    ...startPlace,
    agent,
    settings,
    choose,
    starting: start.isPending ? shownOf(start.variables) : undefined,
    start: (content: string, files: FileMention[] = []) => {
      const { take, giveBack } = outgoing(store, NEW_CHAT_DRAFT, { text: content, files });

      start.mutate({ content, files, images: take().images, giveBack });
    },
  };
};

export type NewChat = ReturnType<typeof useNewChat>;
