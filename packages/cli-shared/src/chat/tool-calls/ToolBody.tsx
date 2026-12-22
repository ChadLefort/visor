import type { DiffRenderable } from '@opentui/core';
import { press } from '@visor/cli-shared/components/press';
import { mix } from '@visor/cli-shared/theme/blend';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import type { Message } from '@visor/shared/chats/transcript';
import type { ToolPresentation } from '@visor/shared/transcript/tool-presentation';
import { Fragment } from 'react';
import type { ReactNode, Ref } from 'react';

import { Code } from '../code/Code';
import { TerminalOutput } from '../code/TerminalOutput';
import { useCodeColors } from '../code/useCodeColors';
import { Prose } from '../transcript/Prose';

const LINES_SHOWN = 40;
const CHARACTERS_SHOWN = 8000;

const capped = (text: string) => {
  const lines = text.split('\n');
  const more = Math.max(0, lines.length - LINES_SHOWN);
  const shown = lines.slice(0, LINES_SHOWN).join('\n');

  if (shown.length > CHARACTERS_SHOWN) {
    return { shown: shown.slice(0, CHARACTERS_SHOWN), rest: '… more' };
  }

  return { shown, rest: more ? `… ${more} more ${more === 1 ? 'line' : 'lines'}` : '' };
};

type LongProps = { text: string; onFull?: () => void; children: (shown: string) => ReactNode };

const Long = ({ text, onFull, children }: LongProps) => {
  const hex = useHex();
  const all = text.trimEnd();

  if (!onFull) return children(all);

  const { shown, rest } = capped(all);

  return (
    <>
      {children(shown)}
      {rest && (
        <text fg={hex.muted} onMouseUp={press(onFull)}>
          {rest}
          <span fg={hex.blue}>{'  v'}</span>
          {' Full screen'}
        </text>
      )}
    </>
  );
};

const patchOf = (path: string, changes: readonly { before: string; after: string }[]) =>
  [
    `--- ${path}`,
    `+++ ${path}`,
    ...changes.flatMap(({ before, after }) => {
      const removed = before ? before.replace(/\n$/, '').split('\n') : [];
      const added = after ? after.replace(/\n$/, '').split('\n') : [];

      return [
        `@@ -${removed.length ? 1 : 0},${removed.length} +${added.length ? 1 : 0},${added.length} @@`,
        ...removed.map((line) => `-${line}`),
        ...added.map((line) => `+${line}`),
      ];
    }),
    '',
  ].join('\n');

const TINT = 0.17;

export const patchColors = ({ inputBg, success, error }: CliColors) => ({
  contextBg: inputBg,
  addedBg: mix(inputBg, success, TINT),
  removedBg: mix(inputBg, error, TINT),
});

type PatchProps = {
  patch: string;
  path: string;
  lineNumbers?: boolean;
  digits?: number;
  ref?: Ref<DiffRenderable>;
};

export const Patch = ({ patch, path, lineNumbers = true, digits, ref }: PatchProps) => {
  const hex = useHex();
  const colors = useCodeColors('path');

  return (
    <diff
      ref={ref}
      diff={patch}
      view="unified"
      filetype={path}
      {...colors}
      showLineNumbers={lineNumbers}
      gutter={{ minDigits: digits }}
      lineNumberFg={hex.muted}
      wrapMode="char"
      {...patchColors(hex)}
      addedSignColor={hex.success}
      removedSignColor={hex.error}
      width="100%"
    />
  );
};

type OutputProps = {
  presentation: ToolPresentation;
  failed: boolean;
  running: boolean;
  onFull?: () => void;
};

const Result = ({
  presentation: { source },
  text,
  failed,
  running,
}: Omit<OutputProps, 'onFull'> & { text: string }) => {
  const hex = useHex();

  if (source && 'path' in source && !failed && !running) {
    return <Code text={text} source={source} />;
  }

  if (source || failed) {
    return <TerminalOutput text={text} color={failed ? hex.error : hex.secondary} />;
  }

  return <Prose text={text} quiet />;
};

const Output = ({ onFull, ...props }: OutputProps) => (
  <Long text={props.presentation.text} onFull={onFull}>
    {(shown) => <Result {...props} text={shown} />}
  </Long>
);

type ToolBodyProps = {
  message: Message;
  presentation: ToolPresentation;
  running: boolean;
  onFull?: () => void;
};

const Input = ({ presentation, onFull }: Pick<ToolBodyProps, 'presentation' | 'onFull'>) => {
  const hex = useHex();
  const { command, fields, inputCode } = presentation;

  return (
    <>
      {command && (
        <box flexDirection="row">
          <text fg={hex.muted} flexShrink={0}>
            {command.folder ? `${command.folder} $ ` : '$ '}
          </text>
          <Code text={command.text} source={{ language: 'bash' }} />
        </box>
      )}
      {inputCode && (
        <>
          <text fg={hex.muted}>{inputCode.label}</text>
          <Long text={inputCode.text} onFull={onFull}>
            {(shown) => <Code text={shown} source={inputCode.source} />}
          </Long>
        </>
      )}
      {fields.map((field) =>
        field.value.includes('\n') ? (
          <Fragment key={field.name}>
            <text fg={hex.muted}>{field.name}</text>
            <Long text={field.value} onFull={onFull}>
              {(shown) => <Prose text={shown} quiet />}
            </Long>
          </Fragment>
        ) : (
          <text key={field.name} fg={hex.secondary} wrapMode="word">
            <span fg={hex.muted}>{`${field.name}  `}</span>
            {field.value}
          </text>
        ),
      )}
    </>
  );
};

export const ToolBody = ({ message, presentation, running, onFull }: ToolBodyProps) => {
  const hex = useHex();
  const { edits, text, notices } = presentation;
  const failed = message.error === true;

  return (
    <box
      flexDirection="column"
      marginLeft={3}
      paddingX={1}
      backgroundColor={hex.inputBg}
      flexShrink={0}
    >
      <Input presentation={presentation} onFull={onFull} />
      {edits && (
        <Patch
          patch={edits.patch ?? patchOf(edits.path, edits.changes)}
          path={edits.path}
          lineNumbers={edits.patch !== undefined}
        />
      )}
      {text !== '' && (!edits || failed) && (
        <Output {...{ presentation, failed, running, onFull }} />
      )}
      {!text && !edits && (
        <text fg={hex.muted}>{running ? 'Waiting for output…' : 'No output.'}</text>
      )}
      {notices.map((notice) => (
        <text key={notice} fg={hex.warn} wrapMode="word">
          {notice}
        </text>
      ))}
    </box>
  );
};
