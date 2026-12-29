import { useQueryClient } from '@tanstack/react-query';
import { asksAtStart, pickedRunsIn } from '@visor/shared/vms/runs-in';
import { useState } from 'react';

import { projectFilesOptions, useSetUpProject } from './project-files';
import { StartQuestion } from './StartQuestion';
import type { Question } from './StartQuestion';

export const useStartQuestion = () => {
  const client = useQueryClient();
  const save = useSetUpProject();
  const [question, setQuestion] = useState<Question>();
  const asks = question?.runsIn.asks;

  const hasNoFiles = async (project: string) => {
    const list = await client
      .query({ ...projectFilesOptions(project), retry: false })
      .catch(() => undefined);

    if (!list || list.files.length) return false;

    await save.mutateAsync({ path: project, files: [] }).catch(() => undefined);

    return true;
  };

  return {
    asksFirst: (next: Question) => {
      const { runsIn, picked, start } = next;
      const vm = pickedRunsIn(runsIn, picked);

      if (!runsIn.asks || !asksAtStart(runsIn, vm)) return false;

      if (runsIn.asks.where) {
        setQuestion(next);

        return true;
      }

      void hasNoFiles(runsIn.asks.project).then((none) => {
        if (none) start(vm);
        else setQuestion(next);
      });

      return true;
    },
    question: question && asks && (
      <StartQuestion {...question} asks={asks} onClose={() => setQuestion(undefined)} />
    ),
  };
};
