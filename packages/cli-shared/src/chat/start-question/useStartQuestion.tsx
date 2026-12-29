import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import type { NewChatPlace, StartVm } from '@visor/shared/chats/chats';
import { ProjectFileListSchema } from '@visor/shared/projects/project-files';
import type { ProjectSetup } from '@visor/shared/projects/projects';
import {
  asksAtStart,
  asksForFiles,
  pickedRunsIn,
  startAfterAnswer,
} from '@visor/shared/vms/runs-in';
import { useEffect, useRef, useState } from 'react';

import { setUpProject } from '../backend/actions';
import { answerKey, startQuestionKey } from '../backend/query-keys';
import { answerQuery, FRESH_MS } from '../backend/useRead';
import { runsInAnswer } from '../facts/usePickedRunsIn';
import { StartQuestion } from './StartQuestion';
import type { Question } from './StartQuestion';

type Start = {
  place: NewChatPlace;
  picked?: StartVm;
  start: (vm: StartVm) => void;
};

type Step = (signal: AbortSignal) => Promise<void>;

const NOT_ASKED = "Not started yet. Start it again to answer its project's question.";

const useRunsInNow = () => {
  const { chats } = useApp();
  const client = useQueryClient();

  return async (place: NewChatPlace) => {
    const { wanted, ...answer } = runsInAnswer(place);

    return wanted
      ? client
          .query({ ...answerQuery(chats, answer), staleTime: FRESH_MS, retry: false })
          .catch(() => undefined)
      : undefined;
  };
};

const useIsShown = () => {
  const isShown = useRef(false);

  useEffect(() => {
    isShown.current = true;

    return () => {
      isShown.current = false;
    };
  }, []);

  return isShown;
};

const useSteps = (about: string) => {
  const { toast } = useToast();
  const client = useQueryClient();
  const answering = useRef<AbortController>(undefined);
  const mutationKey = startQuestionKey(about);

  const { mutate } = useMutation({
    mutationKey,
    mutationFn: (step: () => Promise<void>) => step(),
    onError: (error) => toast(errorMessage(error), 'error'),
  });

  const attempt = (step: Step) => {
    if (client.isMutating({ mutationKey }) > 0) return;

    const { signal } = (answering.current = new AbortController());

    mutate(() =>
      step(signal).catch((error: unknown) => {
        if (!signal.aborted) throw error;
      }),
    );
  };

  return {
    isBusy: useIsMutating({ mutationKey }) > 0,
    attempt,
    stop: () => answering.current?.abort(),
  };
};

export const useStartQuestion = (about: string, onShown?: (isOpen: boolean) => void) => {
  const { chats } = useApp();
  const client = useQueryClient();
  const { toast } = useToast();
  const runsInNow = useRunsInNow();
  const isShown = useIsShown();
  const [question, setQuestion] = useState<Question>();
  const { isBusy, attempt, stop } = useSteps(about);

  const show = (next: Question) => {
    if (!isShown.current) return toast(NOT_ASKED, 'info');

    setQuestion(next);
    onShown?.(true);
  };

  const close = () => {
    setQuestion(undefined);
    onShown?.(false);
  };

  const save = async (asked: Question, answer: Omit<ProjectSetup, 'path'>, signal: AbortSignal) => {
    await setUpProject(chats, { path: asked.asks.project, ...answer });
    void client.invalidateQueries({ queryKey: answerKey(API_PATHS.chatsRunIn) });

    if (signal.aborted) return;

    if (question) close();

    asked.start(asked.goes);
  };

  const settle = async (asked: Question, signal: AbortSignal) => {
    const { asks, runsIn, goes, place } = asked;

    if (!asksForFiles(runsIn, goes)) return save(asked, { vm: place }, signal);

    const list = await chats.get(
      withQuery(API_PATHS.projectFiles, { path: asks.project }),
      ProjectFileListSchema,
      signal,
    );

    if (signal.aborted) return;

    if (list.files.length) show({ ...asked, list });
    else await save(asked, { vm: place, files: [] }, signal);
  };

  const check = async ({ place, picked, start }: Start, signal: AbortSignal) => {
    setQuestion(undefined);

    const runsIn = await runsInNow(place);

    if (!runsIn) return start(picked);

    const vm = pickedRunsIn(runsIn, picked);
    const { asks } = runsIn;

    if (!asks || !asksAtStart(runsIn, vm)) return start(picked && vm);

    const asked = { runsIn, asks, picked, start, goes: vm };

    if (asks.where) show(asked);
    else await settle(asked, signal);
  };

  return {
    ask: (start: Start) => attempt((signal) => check(start, signal)),
    isAsking: isBusy && !question,
    question: question && (
      <StartQuestion
        question={question}
        isBusy={isBusy}
        onPlace={(place) =>
          attempt((signal) =>
            settle({ ...question, place, goes: startAfterAnswer(question.goes, place) }, signal),
          )
        }
        onFiles={(picked) =>
          attempt((signal) => save(question, { vm: question.place, files: picked }, signal))
        }
        onLeave={close}
        onGone={stop}
      />
    ),
  };
};
