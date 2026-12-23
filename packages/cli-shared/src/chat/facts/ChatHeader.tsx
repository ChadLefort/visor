import { TextAttributes } from '@opentui/core';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { Spin } from '@visor/cli-shared/components/Spin';
import { useOpenLink } from '@visor/cli-shared/navigation/useOpenLink';
import { providerColors, useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { stageProgress } from '@visor/shared/chats/stage-progress';
import { hasStages } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { linksOf, ticketPulls } from '@visor/shared/home/dashboard';
import { onInstance } from '@visor/shared/workflow/orchestration';

import { runRow } from '../runs/run-row';
import { useOpenRun } from '../runs/useOpenRun';
import { parentChat } from '../screen/parent-chat';
import { useChat } from '../screen/store';

const LABELS_FIT_AT = 96;

type StepProps = { step: ReturnType<typeof stageProgress>[number]; index: number; wide: boolean };

export const StepMark = ({ step, index }: Omit<StepProps, 'wide'>) => {
  const hex = useHex();

  if (step.current && step.state === 'running') return <Spin color={hex.info} />;

  if (step.state === 'completed') return <span fg={hex.success}>{icons.checkmark}</span>;

  if (step.state === 'skipped') return <span fg={hex.muted}>–</span>;

  if (step.state === 'blocked') return <span fg={hex.error}>{icons.warning}</span>;

  return step.current ? (
    <span fg={hex.warn}>{icons.pause}</span>
  ) : (
    <span fg={hex.muted}>{index + 1}</span>
  );
};

const Step = ({ step, index, wide }: StepProps) => {
  const hex = useHex();
  const named = wide || step.current || step.state === 'completed';
  const color = step.state === 'completed' ? hex.secondary : hex.muted;

  return (
    <>
      <StepMark step={step} index={index} />
      {named && (
        <span
          fg={step.current ? hex.text : color}
          attributes={step.current ? TextAttributes.BOLD : TextAttributes.NONE}
        >
          {` ${step.label}`}
        </span>
      )}
      {step.current && step.state === 'approval' && <span fg={hex.warn}> needs approval</span>}
    </>
  );
};

const StageStepper = ({ ticket, width }: { ticket: Ticket; width: number }) => {
  const hex = useHex();

  return (
    <Line>
      {stageProgress(ticket).map((step, index) => (
        <span key={step.id}>
          {index > 0 && <span fg={hex.border}>{' ── '}</span>}
          <Step step={step} index={index} wide={width >= LABELS_FIT_AT} />
        </span>
      ))}
    </Line>
  );
};

type BackProps = { label: string; onPress: () => void };

const Back = ({ label, onPress }: BackProps) => {
  const hex = useHex();

  return (
    <box flexShrink={1} onMouseUp={press(onPress)}>
      <Line fg={hex.muted}>{`← ${label}`}</Line>
    </box>
  );
};

const Orchestrator = ({ of }: { of: NonNullable<Ticket['runOf']> }) => {
  const openRun = useOpenRun();
  const run = useChat((state) => state.key ?? '');

  return (
    <Back
      label={`${of.summary}${onInstance(of.instance)}`}
      onPress={() => openRun(of, runRow(run))}
    />
  );
};

const SideChatOf = () => {
  const parent = parentChat(useChat((state) => state));

  return parent && <Back label={`Side chat of ${parent.summary}`} onPress={parent.open} />;
};

export const ChatHeader = ({ ticket, width }: { ticket: Ticket; width: number }) => {
  const hex = useHex();
  const [linked] = linksOf(ticket).tickets;
  const pull = ticketPulls(ticket).at(-1);
  const openLink = useOpenLink();

  return (
    <box flexDirection="column" flexShrink={0} paddingX={1}>
      <box flexDirection="row" justifyContent="space-between" gap={2}>
        <box flexDirection="row" gap={2} flexShrink={1}>
          {ticket.runOf && <Orchestrator of={ticket.runOf} />}
          <SideChatOf />
          <Line fg={hex.text} attributes={TextAttributes.BOLD}>
            {ticket.summary}
          </Line>
        </box>
        <box flexDirection="row" gap={3} flexShrink={0}>
          {linked && (
            <text
              fg={hex.secondary}
              onMouseUp={press(() => openLink({ kind: 'jira', key: linked.id }))}
            >
              <span fg={providerColors.jira}>{`${icons.jira} `}</span>
              {linked.id}
            </text>
          )}
          {pull && (
            <text fg={hex.secondary} onMouseUp={press(() => openLink(pull.url))}>
              <span fg={hex.muted}>{`${icons.pullRequest} `}</span>
              {`#${pull.number}`}
            </text>
          )}
        </box>
      </box>
      {hasStages(ticket) && <StageStepper ticket={ticket} width={width} />}
    </box>
  );
};
