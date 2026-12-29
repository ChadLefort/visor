import { TextAttributes } from '@opentui/core';
import type { ScrollBoxRenderable } from '@opentui/core';
import { Prose } from '@visor/cli-shared/code/Prose';
import { press } from '@visor/cli-shared/components/press';
import type { Move } from '@visor/cli-shared/navigation/moves';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { scrollbar } from '@visor/cli-shared/theme/scrollbar';
import { agentTone } from '@visor/shared/agents/agent-tones';
import { councilWorking } from '@visor/shared/agents/council-progress';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { batchSummary, RUN_STEPS } from '@visor/shared/transcript/tool-batches';
import { useEffect, useRef, useState } from 'react';

import { toneColor } from '../agents/agent-look';
import { CardRow } from '../cards/CardRow';
import { reportRowSpaced } from '../council/report-rows';
import { CouncilHeading, ReportRowView } from '../council/ReportRows';
import { AttachmentRow } from '../images/AttachmentRow';
import { LinkPicker } from '../links/LinkPicker';
import { messageLinks } from '../links/message-links';
import { CarryOnRow, RunHeading } from '../runs/RunHeading';
import { useChat } from '../screen/store';
import type { ChatPane } from '../screen/store';
import { FullOutput } from '../tool-calls/FullOutput';
import { BatchRow, ToolRow } from '../tool-calls/ToolRow';
import { markWithin } from '../window/mark-within';
import { EarlierMessages, useEarlierScroll } from './EarlierMessages';
import type { Earlier } from './EarlierMessages';
import { MessageRow, reportedBy } from './MessageRow';
import { isReportRow, transcriptRows } from './transcript-rows';
import type { TranscriptRow, TranscriptSource } from './transcript-rows';
import { TurnPicker } from './TurnPicker';
import { useTranscriptKeys } from './useTranscriptKeys';
import { Working } from './Working';

type HeadingProps = {
  row: TranscriptRow;
  indent: number;
  speaker?: StageAgentProgress;
  agents: readonly StageAgentProgress[];
  selected: boolean;
};

const AgentHeading = ({ row, indent, agents, selected }: HeadingProps) => {
  const hex = useHex();
  const openAgent = useChat((state) => state.openAgent);

  if (row.type !== 'message') return null;

  const agent = reportedBy(row.message, agents);
  const color = toneColor(hex, agentTone(agent?.color));

  return (
    <box
      flexDirection="row"
      justifyContent="space-between"
      backgroundColor={selected ? hex.focusBg : undefined}
      onMouseUp={agent && press(() => openAgent(agent.id))}
    >
      <text>
        <span fg={color}>{markWithin(agent?.icon ?? icons.robot, indent)}</span>
        <span fg={selected ? hex.primary : color} attributes={TextAttributes.BOLD}>
          {row.message.agent ?? 'Subagent'}
        </span>
        <span fg={hex.muted}>{'  Background report'}</span>
      </text>
      {agent && <text fg={hex.muted}>→</text>}
    </box>
  );
};

const Heading = (props: HeadingProps) => {
  const { row, indent, speaker } = props;
  const hex = useHex();

  if (row.heading === 'agent') return <AgentHeading {...props} />;

  if (row.heading === 'run' && row.type === 'message' && row.message.run) {
    return <RunHeading run={row.message.run} indent={indent} selected={props.selected} />;
  }

  if (row.type === 'council') return <CouncilHeading name={row.name} indent={indent} />;

  if (row.heading !== 'visor') return null;

  const color = speaker ? toneColor(hex, agentTone(speaker.color)) : hex.primary;

  return (
    <text>
      <span fg={color}>{markWithin(speaker ? (speaker.icon ?? icons.robot) : '◉', indent)}</span>
      <span fg={speaker ? color : hex.text} attributes={TextAttributes.BOLD}>
        {speaker ? (speaker.agentName ?? 'Subagent') : 'Visor'}
      </span>
    </text>
  );
};

type RowContentProps = {
  row: TranscriptRow;
  stages: TranscriptSource['stages'];
  selected: boolean;
  onPress: () => void;
  stop?: Move;
};

const RowContent = ({ row, stages, selected, onPress, stop }: RowContentProps) => {
  const show = useChat((state) => state.open);
  const { open } = row;

  if (row.type === 'batch' || row.type === 'run') {
    const { calls, working } = row;
    const summary = row.type === 'run' ? RUN_STEPS : batchSummary(calls);

    return <BatchRow {...{ calls, summary, working, open, selected, onPress }} />;
  }

  if (row.type === 'tool') {
    const { call, nested } = row;

    const onFull = () => show('output', row.id);

    return <ToolRow {...{ call, nested, stages, open, selected, onPress, onFull }} />;
  }

  if (row.type === 'attachment') {
    return <AttachmentRow attachment={row.attachment} {...{ selected, onPress }} />;
  }

  if (row.type === 'card') return <CardRow card={row.card} {...{ selected, onPress }} />;

  if (row.type === 'carry-on') return <CarryOnRow selected={selected} onPress={onPress} />;

  if (isReportRow(row)) return <ReportRowView row={row} selected={selected} onPress={onPress} />;

  return <MessageRow {...{ message: row.message, stages, open, selected, onPress, stop }} />;
};

const spaced = (row: TranscriptRow, before?: TranscriptRow) =>
  Boolean(row.heading) ||
  row.type === 'message' ||
  (before?.type === 'message' && row.type !== 'attachment') ||
  (isReportRow(row) && reportRowSpaced(row, before));

type RowProps = RowContentProps &
  Omit<HeadingProps, 'row' | 'selected'> & {
    before?: TranscriptRow;
  };

const isReply = (row: TranscriptRow) =>
  row.type === 'message' && row.message.role === 'assistant' && row.message.thinking === undefined;

const Row = ({ row, before, indent, speaker, agents, ...content }: RowProps) => {
  const hex = useHex();
  const marked = content.selected && isReply(row);

  return (
    <box
      id={row.id}
      flexDirection="column"
      flexShrink={0}
      marginTop={spaced(row, before) ? 1 : 0}
      paddingRight={1}
    >
      <Heading {...{ row, indent, speaker, agents }} selected={content.selected} />
      <box flexDirection="column" paddingLeft={indent}>
        {marked && (
          <box
            position="absolute"
            left={0}
            width={1}
            height="100%"
            border={['left']}
            borderColor={hex.primary}
          />
        )}
        <RowContent row={row} {...content} />
      </box>
    </box>
  );
};

const AT_END_ROWS = 2;

const useAtEnd = (box: React.RefObject<ScrollBoxRenderable | null>) => {
  const [atEnd, setAtEnd] = useState(true);

  useEffect(() => {
    const bar = box.current?.verticalScrollBar;

    if (!bar) return;

    const read = () => {
      const current = box.current;

      if (!current) return;

      setAtEnd(current.scrollTop + current.viewport.height >= current.scrollHeight - AT_END_ROWS);
    };

    bar.on('change', read);

    return () => {
      bar.off('change', read);
    };
  }, [box]);

  return atEnd;
};

const Latest = ({ onPress }: { onPress: () => void }) => {
  const hex = useHex();

  return (
    <box position="absolute" bottom={0} width="100%" alignItems="center">
      <text
        fg={hex.text}
        bg={hex.focusBg}
        attributes={TextAttributes.BOLD}
        onMouseUp={press(onPress)}
      >
        {'  ↓ Latest  '}
      </text>
    </box>
  );
};

type LiveReplyProps = {
  source: TranscriptSource;
  waiting?: ConversationSnapshot['responseActivity'];
  speaking: boolean;
  indent: number;
  speaker?: StageAgentProgress;
};

const LiveReply = ({ source, waiting, speaking, indent, speaker }: LiveReplyProps) => {
  const { partial, partialThinking } = source;

  const row: TranscriptRow = {
    type: 'message',
    id: 'live',
    heading: speaking ? undefined : 'visor',
    message: { id: 'live', role: 'assistant', text: partial },
    open: false,
  };

  return (
    <box flexDirection="column" flexShrink={0} marginTop={1} paddingRight={1}>
      <Heading {...{ row, indent, speaker }} agents={[]} selected={false} />
      <box flexDirection="column" paddingLeft={indent}>
        {partialThinking && !partial && <Prose text={partialThinking} streaming quiet />}
        {partial && <Prose text={partial} streaming />}
        {waiting && (
          <Working
            activity={waiting}
            council={source.councils?.some((run) => councilWorking(run) && run.phase !== 'decide')}
          />
        )}
      </box>
    </box>
  );
};

type TranscriptProps = {
  source: TranscriptSource;
  waiting?: ConversationSnapshot['responseActivity'];
  agents: readonly StageAgentProgress[];
  speaker?: StageAgentProgress;
  earlier?: Earlier;
  below?: ChatPane;
  narrow: boolean;
  empty: string;
};

type RowsProps = Pick<TranscriptProps, 'agents' | 'speaker'> & {
  rows: readonly TranscriptRow[];
  stages: TranscriptSource['stages'];
  indent: number;
  selected?: string;
  keys: Pick<ReturnType<typeof useTranscriptKeys>, 'activate' | 'stopOf'>;
};

const Rows = ({ rows, stages, indent, speaker, agents, selected, keys }: RowsProps) =>
  rows.map((row, index) => (
    <Row
      key={row.id}
      {...{ row, stages, indent, speaker, agents }}
      before={rows[index - 1]}
      selected={row.id === selected}
      onPress={() => keys.activate(row)}
      stop={keys.stopOf(row)}
    />
  ));

const OpenOutput = ({ rows, stages }: Pick<RowsProps, 'rows' | 'stages'>) => {
  const target = useChat((state) => (state.overlay === 'output' ? state.target : undefined));
  const row = rows.find(({ id }) => id === target);

  return row?.type === 'tool' && <FullOutput call={row.call} stages={stages} />;
};

export const Transcript = ({
  source,
  waiting,
  agents,
  speaker,
  earlier,
  below = 'composer',
  narrow,
  empty,
}: TranscriptProps) => {
  const hex = useHex();
  const box = useRef<ScrollBoxRenderable>(null);
  const folds = useChat((state) => state.folds);

  const focused = useChat((state) => state.pane === 'transcript' && !state.overlay);
  const choosing = useChat((state) => state.overlay === 'links');
  const jumping = useChat((state) => state.overlay === 'turns');
  const rows = transcriptRows(source, folds);

  const keys = useTranscriptKeys({ box, rows, source, agents, speaker, earlier, below });

  useEarlierScroll({ box, rows, earlier });

  const selected = focused ? keys.current : undefined;
  const atEnd = useAtEnd(box);
  const latest = useChat((state) => state.latest);

  useEffect(() => box.current?.scrollTo(Number.POSITIVE_INFINITY), [latest]);

  const indent = narrow ? 3 : 4;
  const speaking = rows.findLast((row) => row.heading)?.heading === 'visor';

  const working = Boolean(source.partial || source.partialThinking || waiting);

  return (
    <box flexGrow={1} flexShrink={1} minHeight={3}>
      <scrollbox
        ref={box}
        height="100%"
        stickyScroll
        stickyStart="bottom"
        focusable={false}
        verticalScrollbarOptions={scrollbar(hex)}
      >
        {!rows.length && !working && (
          <text fg={hex.muted} paddingTop={1}>
            {empty}
          </text>
        )}
        {earlier && <EarlierMessages earlier={earlier} />}
        <Rows {...{ rows, indent, speaker, agents, selected, keys }} stages={source.stages} />
        {working && <LiveReply {...{ source, waiting, speaking, indent, speaker }} />}
        <box height={1} flexShrink={0} />
      </scrollbox>
      {!atEnd && <Latest onPress={keys.toEnd} />}
      {jumping && <TurnPicker turns={keys.turns} earlier={earlier} onPick={keys.toTurn} />}
      {choosing && <LinkPicker links={messageLinks(source.messages)} />}
      <OpenOutput rows={rows} stages={source.stages} />
    </box>
  );
};
