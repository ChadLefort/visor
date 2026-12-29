import { useQueryClient } from '@tanstack/react-query';
import { asksAtStart, pickedRunsIn } from '@visor/shared/vms/runs-in';
import { useEffect, useRef, useState } from 'react';

import { projectFilesOptions, useSetUpProject } from './project-files';
import { StartQuestion } from './StartQuestion';
import type { Question } from './StartQuestion';

export const useStartQuestion = () => {
  const client = useQueryClient();
  const save = useSetUpProject();
  const [question, setQuestion] = useState<Question>();
  const checking = useRef(false);
  const left = useRef(false);
  const [isChecking, setIsChecking] = useState(false);
  const asks = question?.runsIn.asks;

  useEffect(() => {
    left.current = false;

    return () => {
      left.current = true;
    };
  }, []);

  const hasNoFiles = async (project: string) => {
    const list = await client
      .query({ ...projectFilesOptions(project), retry: false })
      .catch(() => undefined);

    if (left.current || !list || list.files.length) return false;

    await save.mutateAsync({ path: project, files: [] }).catch(() => undefined);

    return !left.current;
  };

  const check = async (project: string, next: Question, vm: string | null) => {
    checking.current = true;
    setIsChecking(true);

    const none = await hasNoFiles(project);

    checking.current = false;
    setIsChecking(false);

    if (none) next.start(vm);
    else setQuestion(next);
  };

  return {
    isChecking,
    asksFirst: (next: Question) => {
      if (checking.current) return true;

      const { runsIn, picked } = next;
      const vm = pickedRunsIn(runsIn, picked);

      if (!runsIn.asks || !asksAtStart(runsIn, vm)) return false;

      if (runsIn.asks.where) {
        setQuestion(next);

        return true;
      }

      void check(runsIn.asks.project, next, vm);

      return true;
    },
    question: question && asks && (
      <StartQuestion {...question} asks={asks} onClose={() => setQuestion(undefined)} />
    ),
  };
};
