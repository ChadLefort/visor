import { TextAttributes } from '@opentui/core';
import { Prose } from '@visor/cli-shared/code/Prose';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColor } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { memberLabel, memberTitle } from '@visor/shared/agents/council';
import type { CouncilMember } from '@visor/shared/agents/council';
import { severityTone } from '@visor/shared/agents/council-findings';
import type { Finding, Tone } from '@visor/shared/agents/council-findings';
import { STATE_WORDS } from '@visor/shared/agents/council-progress';

import { useModelNames } from '../agents/useAgentModel';
import { columnWidths, inColumn } from '../dock/columns';
import { Badge } from '../window/Badge';
import { markWithin } from '../window/mark-within';
import type { ReportRow } from './report-rows';

const TONES: Record<Tone, CliColor> = { danger: 'error', warning: 'warn', muted: 'muted' };

export const CouncilHeading = ({ name, indent }: { name: string; indent: number }) => {
  const hex = useHex();

  return (
    <Line>
      <span fg={hex.purple}>{markWithin(icons.robot, indent)}</span>
      <span fg={hex.text} attributes={TextAttributes.BOLD}>
        {`Council: ${name}  `}
      </span>
      <Badge>Council report</Badge>
    </Line>
  );
};

type FindingRowProps = {
  finding: Finding;
  ticked: boolean;
  selected: boolean;
  onPress: () => void;
};

const FindingRow = ({ finding, ticked, selected, onPress }: FindingRowProps) => {
  const hex = useHex();
  const { severity, path, text, source } = finding;

  return (
    <box
      flexDirection="column"
      backgroundColor={selected ? hex.focusBg : undefined}
      onMouseUp={press(onPress)}
    >
      <box flexDirection="row" justifyContent="space-between" gap={2}>
        <Line>
          <span fg={ticked ? hex.success : hex.muted}>
            {`${ticked ? icons.checkmark : icons.circle}  `}
          </span>
          <span fg={hex[TONES[severityTone(severity)]]} attributes={TextAttributes.BOLD}>
            {`${severity}  `}
          </span>
          <span fg={hex.info}>{path ?? ''}</span>
        </Line>
        {source && (
          <text fg={hex.muted} flexShrink={0}>
            {source}
          </text>
        )}
      </box>
      <box paddingLeft={3}>
        <Prose text={text} />
      </box>
    </box>
  );
};

const changesOf = ({ diff }: CouncilMember) =>
  diff
    ? `+${diff.added} -${diff.removed}, ${diff.files} ${diff.files === 1 ? 'file' : 'files'}`
    : 'None';

const WorkersTable = ({ workers }: { workers: readonly CouncilMember[] }) => {
  const hex = useHex();
  const nameOf = useModelNames(workers.some(({ model }) => model));

  const rows = [
    ['Worker', 'Model', 'Changes', 'State'],
    ...workers.map((worker) => [
      memberTitle(worker),
      nameOf(worker.model) ?? memberLabel(worker),
      changesOf(worker),
      worker.error ?? STATE_WORDS[worker.state],
    ]),
  ];

  const widths = columnWidths(rows, Number.POSITIVE_INFINITY);

  return (
    <box flexDirection="column">
      {rows.map((cells, row) => (
        <Line key={row} fg={row ? hex.text : hex.muted}>
          {cells.map((cell, column) => inColumn(cell, widths[column] ?? 0)).join('')}
        </Line>
      ))}
    </box>
  );
};

type ReportRowViewProps = { row: ReportRow; selected: boolean; onPress: () => void };

export const ReportRowView = ({ row, selected, onPress }: ReportRowViewProps) => {
  const hex = useHex();
  const lit = selected ? hex.focusBg : undefined;

  switch (row.type) {
    case 'council':
      return null;
    case 'prose':
      return <Prose text={row.text} />;
    case 'landed':
      return <text fg={hex.success}>{row.text}</text>;
    case 'workers':
      return <WorkersTable workers={row.workers} />;
    case 'review':
      return (
        <text bg={lit} width="100%" onMouseUp={press(onPress)}>
          <span fg={hex.muted}>{row.open ? '▾ ' : '▸ '}</span>
          <span fg={selected ? hex.primary : hex.text} attributes={TextAttributes.BOLD}>
            {row.title}
          </span>
        </text>
      );
    case 'finding':
      return <FindingRow finding={row.finding} ticked={row.open} {...{ selected, onPress }} />;
    case 'fix':
      return (
        <text bg={lit} width="100%" onMouseUp={press(onPress)}>
          <span fg={hex.primary} attributes={TextAttributes.BOLD}>
            {row.label}
          </span>
          <span fg={hex.blue} attributes={TextAttributes.BOLD}>
            {'  f'}
          </span>
        </text>
      );
  }
};
