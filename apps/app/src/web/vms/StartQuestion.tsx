import { useQuery } from '@tanstack/react-query';
import { pickedFiles } from '@visor/shared/projects/project-files';
import { repositoryName } from '@visor/shared/projects/project-groups';
import {
  asksForFiles,
  pickedRunsIn,
  savablePlaces,
  startAfterAnswer,
  suggestedPlace,
} from '@visor/shared/vms/runs-in';
import type { RunsIn } from '@visor/shared/vms/runs-in';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { useState } from 'react';
import type { FC } from 'react';

import { FilePicker } from './FilePicker';
import { PlaceChoices } from './PlaceChoices';
import { projectFilesOptions, useSetUpProject } from './project-files';
import './assets/project-files.css';

const WORDS = VM_WORDS.ask;

export type Question = {
  runsIn: RunsIn;
  picked: string | null | undefined;
  start: (vm: string | null) => void;
};

type StartQuestionProps = Question & {
  asks: NonNullable<RunsIn['asks']>;
  onClose: () => void;
};

const useAnswer = ({ runsIn, picked: chosen, asks, start, onClose }: StartQuestionProps) => {
  const vm = pickedRunsIn(runsIn, chosen);
  const [place, setPlace] = useState(() => suggestedPlace(runsIn, chosen));
  const [files, setFiles] = useState<string[]>();
  const save = useSetUpProject();
  const goes = asks.where ? startAfterAnswer(vm, place) : vm;
  const asksFiles = asksForFiles(runsIn, goes);
  const list = useQuery({ ...projectFilesOptions(asks.project), enabled: asksFiles });
  const picked = files ?? (list.data ? pickedFiles(list.data) : undefined);

  return {
    place,
    setPlace,
    setFiles,
    asksFiles,
    list,
    picked,
    save,
    answer: () =>
      save.mutate(
        {
          path: asks.project,
          ...(asks.where ? { vm: place } : {}),
          ...(asksFiles && picked ? { files: picked } : {}),
        },
        {
          onSuccess: () => {
            onClose();
            start(goes);
          },
        },
      ),
  };
};

export const StartQuestion: FC<StartQuestionProps> = (props) => {
  const { runsIn, asks, onClose } = props;
  const { place, setPlace, setFiles, asksFiles, list, picked, save, answer } = useAnswer(props);

  const title = asks.where
    ? WORDS.title.replace('{project}', () => repositoryName(asks.project))
    : WORDS.filesTitle;

  return (
    <ConfirmDialog
      isOpen
      onOpenChange={onClose}
      title={title}
      tone="primary"
      confirmLabel={WORDS.start}
      pendingLabel="Starting..."
      action={save}
      confirmDisabled={asksFiles && list.isPending}
      onConfirm={answer}
    >
      <div className="start-question">
        {asks.where && (
          <PlaceChoices
            choices={savablePlaces(runsIn)}
            vm={place}
            onChange={setPlace}
            isDisabled={save.isPending}
          />
        )}
        {asksFiles && (
          <FilePicker
            list={list.data}
            error={list.error}
            onRetry={() => void list.refetch()}
            value={picked ?? []}
            onChange={setFiles}
            isDisabled={save.isPending}
          />
        )}
      </div>
    </ConfirmDialog>
  );
};
