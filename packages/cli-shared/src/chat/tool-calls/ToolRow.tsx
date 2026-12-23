import { TextAttributes } from '@opentui/core';
import { ShellLine } from '@visor/cli-shared/code/ShellLine';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { Spin } from '@visor/cli-shared/components/Spin';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColor } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { TicketStage } from '@visor/shared/chats/ticket';
import { toolInfo } from '@visor/shared/tools/tool-catalog';
import type { ToolMetadata } from '@visor/shared/tools/tool-catalog';
import { batchSummary, workingSummary } from '@visor/shared/transcript/tool-batches';
import type { ToolCall } from '@visor/shared/transcript/tool-batches';
import { toolPresentation } from '@visor/shared/transcript/tool-presentation';
import type { ToolPresentation } from '@visor/shared/transcript/tool-presentation';

import { ToolBody } from './ToolBody';

const TOOL_LOOKS: Record<NonNullable<ToolMetadata['icon']>, [icon: string, color: CliColor]> = {
  file: [icons.log, 'info'],
  edit: [icons.pencil, 'orange'],
  terminal: [icons.terminal, 'success'],
  flag: [icons.flag, 'warn'],
  folder: [icons.folder, 'info'],
  agent: [icons.robot, 'info'],
  checklist: [icons.checklist, 'blue'],
  question: [icons.question, 'blue'],
  search: [icons.search, 'info'],
  globe: [icons.globe, 'info'],
  image: [icons.image, 'purple'],
};

const toolLook = (name: string): [icon: string, color: CliColor] => {
  if (name.startsWith('mcp__')) return [icons.plug, 'purple'];

  const icon = toolInfo(name)?.icon;

  return icon ? TOOL_LOOKS[icon] : [icons.wrench, 'secondary'];
};

type SubjectProps = { presentation: ToolPresentation; selected: boolean };

const Subject = ({ presentation, selected }: SubjectProps) => {
  const hex = useHex();
  const { command, label, subject, subjectParts } = presentation;
  const { lead, strong, rest } = subjectParts;
  const plain = rest || (strong ? '' : subject);

  if (command) {
    return (
      <ShellLine command={`${lead}${strong}${plain}`}>
        <span fg={hex.muted}>{lead}</span>
        <span fg={selected ? hex.primary : hex.text} attributes={TextAttributes.BOLD}>
          {strong}
        </span>
        <span fg={hex.secondary}>{plain}</span>
      </ShellLine>
    );
  }

  return (
    <>
      <span fg={selected ? hex.primary : hex.secondary}>{label}</span>
      <span fg={hex.muted}>{`  ${lead}`}</span>
      <span fg={hex.info}>{strong}</span>
      <span fg={hex.secondary}>{plain}</span>
    </>
  );
};

type RowEndProps = { presentation: ToolPresentation; failed: boolean; open: boolean };

const RowEnd = ({ presentation, failed, open }: RowEndProps) => {
  const hex = useHex();
  const { stats } = presentation;

  return (
    <text fg={hex.muted} flexShrink={0}>
      {stats?.added ? <span fg={hex.success}>{` +${stats.added}`}</span> : null}
      {stats?.removed ? <span fg={hex.error}>{` −${stats.removed}`}</span> : null}
      {failed && <span fg={hex.error}> failed</span>}
      {open ? ' ▾' : ' ▸'}
    </text>
  );
};

export type Stages = readonly TicketStage[] | undefined;

export const shownTool = ({ message, liveTool }: ToolCall, stages: Stages, open: boolean) => {
  const name = message.toolName ?? 'Tool output';
  const running = liveTool !== undefined;
  const failed = message.error === true && !running;

  const presentation = toolPresentation(
    name,
    message.toolArguments || (liveTool?.arguments ?? ''),
    liveTool?.output ?? message.text,
    failed,
    message.toolEdit,
    undefined,
    open,
    stages,
  );

  return { name, message, presentation, running, failed };
};

type RowProps = { selected: boolean; open: boolean; onPress: () => void };

type ToolRowProps = RowProps & {
  call: ToolCall;
  nested: boolean;
  stages: Stages;
  onFull: () => void;
};

export const ToolRow = (props: ToolRowProps) => {
  const { call, nested, stages, open, selected, onPress, onFull } = props;
  const hex = useHex();
  const { name, message, presentation, running, failed } = shownTool(call, stages, open);
  const [icon, color] = toolLook(name);

  return (
    <box flexDirection="column" marginLeft={nested ? 3 : 0}>
      <box
        flexDirection="row"
        justifyContent="space-between"
        backgroundColor={selected ? hex.focusBg : undefined}
        onMouseUp={press(onPress)}
      >
        <Line>
          {running ? (
            <Spin color={hex.info} />
          ) : (
            <span fg={failed ? hex.error : hex[color]}>{icon}</span>
          )}
          {'  '}
          <Subject presentation={presentation} selected={selected} />
          <span fg={failed ? hex.error : hex.muted}>
            {presentation.note && !open ? `  ${presentation.note}` : ''}
          </span>
        </Line>
        <RowEnd presentation={presentation} failed={failed} open={open} />
      </box>
      {open && <ToolBody {...{ message, presentation, running, onFull }} />}
    </box>
  );
};

type BatchRowProps = RowProps & { calls: ToolCall[]; working: boolean };

export const BatchRow = ({ calls, working, open, selected, onPress }: BatchRowProps) => {
  const hex = useHex();
  const failed = calls.filter(({ message, liveTool }) => message.error && !liveTool).length;

  return (
    <box
      flexDirection="row"
      justifyContent="space-between"
      backgroundColor={selected ? hex.focusBg : undefined}
      onMouseUp={press(onPress)}
    >
      <Line fg={selected ? hex.primary : hex.secondary}>
        {working ? <Spin color={hex.info} /> : <span fg={hex.muted}>{icons.checklist}</span>}
        {`  ${working ? workingSummary(calls) : batchSummary(calls)}`}
      </Line>
      <text fg={hex.muted} flexShrink={0}>
        {failed > 0 && <span fg={hex.error}>{` ${failed} failed`}</span>}
        {open ? ' ▾' : ' ▸'}
      </text>
    </box>
  );
};
