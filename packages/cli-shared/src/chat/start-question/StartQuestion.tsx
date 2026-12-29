import { Picker } from '@visor/cli-shared/popup/Picker';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { StartVm } from '@visor/shared/chats/chats';
import { pickedFiles } from '@visor/shared/projects/project-files';
import type { ProjectFileList } from '@visor/shared/projects/project-files';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { placeNote, savablePlaces, suggestedPlace } from '@visor/shared/vms/runs-in';
import type { RunsIn } from '@visor/shared/vms/runs-in';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { useEffect, useEffectEvent, useState } from 'react';

const { ask: WORDS, files: FILES } = VM_WORDS;
const STARTING = 'Starting...';
const FILE_ROWS = 12;

export type Question = {
  runsIn: RunsIn;
  asks: NonNullable<RunsIn['asks']>;
  picked: StartVm;
  goes: string | null;
  place?: string | null;
  list?: ProjectFileList;
  start: (vm: StartVm) => void;
};

type StepProps = { isBusy: boolean; onLeave: () => void };

type PlaceStepProps = StepProps & {
  question: Question;
  onPlace: (vm: string | null) => void;
};

const placeId = (vm: string | null) => vm ?? 'host';

const PlaceStep = ({ question, isBusy, onPlace, onLeave }: PlaceStepProps) => {
  const { runsIn, asks, picked } = question;

  return (
    <Picker
      title={WORDS.title.replace('{project}', () => repositoryName(asks.project))}
      about={isBusy ? STARTING : undefined}
      wide
      searchable={false}
      initial={placeId(suggestedPlace(runsIn, picked))}
      empty=""
      onLeave={onLeave}
      items={savablePlaces(runsIn).map((choice) => ({
        id: placeId(choice.vm),
        label: choice.label,
        detail: placeNote(choice),
        run: () => onPlace(choice.vm),
      }))}
    />
  );
};

type FilesStepProps = StepProps & {
  list: ProjectFileList;
  onFiles: (files: string[]) => void;
};

const FilesStep = ({ list, isBusy, onFiles, onLeave }: FilesStepProps) => {
  const hex = useHex();
  const [ticked, setTicked] = useState<readonly string[]>(() => pickedFiles(list));
  const paths = list.files.map(({ path }) => path);

  const toggle = (path: string) => {
    if (isBusy) return;

    setTicked((before) =>
      before.includes(path) ? before.filter((each) => each !== path) : [...before, path],
    );
  };

  const row = (path: string, group?: string) => ({
    id: path,
    label: path,
    group,
    mark: (
      <span fg={ticked.includes(path) ? hex.success : hex.muted}>
        {ticked.includes(path) ? icons.checkmark : icons.circle}
      </span>
    ),
    run: () => toggle(path),
  });

  return (
    <Picker
      title={WORDS.filesTitle}
      about={`${ticked.length} of ${paths.length} ticked`}
      note={[FILES.note, list.more && FILES.more].filter(Boolean).join(' ')}
      wide
      searchable={false}
      maxRows={FILE_ROWS}
      empty=""
      onLeave={onLeave}
      onKey={(key, item) => {
        if (key !== 'space' || !item) return false;

        toggle(item.id);

        return true;
      }}
      confirm={{
        label: isBusy ? STARTING : WORDS.start,
        key: 's',
        run: () => onFiles(paths.filter((path) => ticked.includes(path))),
      }}
      items={[
        ...list.files.filter((file) => !file.production).map(({ path }) => row(path)),
        ...list.files
          .filter((file) => file.production)
          .map(({ path }) => row(path, FILES.production)),
      ]}
    />
  );
};

type StartQuestionProps = StepProps & {
  question: Question;
  onPlace: PlaceStepProps['onPlace'];
  onFiles: FilesStepProps['onFiles'];
  onGone: () => void;
};

export const StartQuestion = (props: StartQuestionProps) => {
  const { question, isBusy, onPlace, onFiles, onLeave, onGone } = props;
  const gone = useEffectEvent(onGone);

  useEffect(() => () => gone(), []);

  return question.list ? (
    <FilesStep list={question.list} {...{ isBusy, onFiles, onLeave }} />
  ) : (
    <PlaceStep {...{ question, isBusy, onPlace, onLeave }} />
  );
};
