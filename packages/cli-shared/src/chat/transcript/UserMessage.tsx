import { TextAttributes } from '@opentui/core';
import { Prose } from '@visor/cli-shared/code/Prose';
import { ShellLine } from '@visor/cli-shared/code/ShellLine';
import { TerminalOutput } from '@visor/cli-shared/code/TerminalOutput';
import { press } from '@visor/cli-shared/components/press';
import { Spin } from '@visor/cli-shared/components/Spin';
import type { Move } from '@visor/cli-shared/navigation/moves';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { Message } from '@visor/shared/chats/transcript';
import type { SkillBlock } from '@visor/shared/skills/skill-block';
import type { ShellCommand } from '@visor/shared/terminal/shell-command';

import { SendNotes } from '../cards/SendNotes';
import { FoldRow } from './FoldRow';
import type { FoldProps } from './FoldRow';
import { userText } from './user-text';

const SHELL_STATUS = {
  running: 'Running',
  done: '',
  stopped: 'Stopped',
  failed: 'Failed',
} as const;

type ShellEntryProps = { shell: ShellCommand; stop?: Move };

const ShellEntry = ({ shell, stop }: ShellEntryProps) => {
  const hex = useHex();
  const failed = shell.status === 'failed' || Boolean(shell.exitCode);
  const outcome = shell.exitCode ? `Exit ${shell.exitCode}` : SHELL_STATUS[shell.status];
  const took = shell.status === 'running' ? '' : `${(shell.durationMs / 1000).toFixed(1)}s`;
  const status = [outcome, took].filter(Boolean).join('  ');

  return (
    <box flexDirection="column">
      <text fg={hex.text}>
        <span fg={hex.purple}>{`${icons.terminal}  `}</span>
        <ShellLine command={shell.command}>{shell.command}</ShellLine>
        <span fg={failed ? hex.error : hex.muted}>{status && `  ${status}`}</span>
        {shell.status === 'running' && <Spin color={hex.info} />}
      </text>
      {stop && (
        <text fg={hex.blue} onMouseUp={press(stop.run)}>
          {stop.label}
        </text>
      )}
      {shell.truncated && <text fg={hex.muted}>Earlier output truncated</text>}
      {shell.output.trim() !== '' && (
        <TerminalOutput text={shell.output.trimEnd()} color={hex.secondary} />
      )}
      {!shell.shared && <text fg={hex.muted}>Visor doesn't see this one.</text>}
    </box>
  );
};

const Skill = ({ skill, ...fold }: FoldProps & { skill: SkillBlock }) => {
  const hex = useHex();

  return (
    <>
      <FoldRow label={`Skill ${skill.name}`} {...fold} />
      {fold.open && (
        <>
          <text fg={hex.muted} wrapMode="char">
            {skill.location}
          </text>
          <Prose text={skill.body} quiet />
        </>
      )}
    </>
  );
};

type UserMessageProps = FoldProps & { message: Message; stop?: Move };

export const UserMessage = ({ message, stop, ...fold }: UserMessageProps) => {
  const hex = useHex();
  const { shell, sendOutcome } = message;
  const { text, notes, skill } = userText(message.text, sendOutcome);

  return (
    <box flexDirection="column" backgroundColor={hex.focusBg} paddingX={2} paddingY={1}>
      <text fg={fold.selected ? hex.primary : hex.text} attributes={TextAttributes.BOLD}>
        You
      </text>
      <SendNotes switched={sendOutcome?.switched} workflow={sendOutcome?.workflow} />
      {skill && <Skill skill={skill} {...fold} />}
      {shell ? <ShellEntry shell={shell} stop={stop} /> : text !== '' && <Prose text={text} />}
      {notes.map((note) => (
        <text key={note} fg={hex.muted}>
          {note}
        </text>
      ))}
    </box>
  );
};
