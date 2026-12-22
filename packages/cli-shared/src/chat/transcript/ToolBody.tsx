import { mix } from '@visor/cli-shared/theme/blend';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { Message } from '@visor/shared/chats/transcript';
import type { ToolPresentation } from '@visor/shared/transcript/tool-presentation';

import { Code } from '../code/Code';
import { TerminalOutput } from '../code/TerminalOutput';
import { useCodeColors } from '../code/useCodeColors';
import { Prose } from './Prose';

const LINES_SHOWN = 40;

const capped = (text: string) => {
  const lines = text.trimEnd().split('\n');
  const more = lines.length - LINES_SHOWN;

  return { shown: lines.slice(0, LINES_SHOWN).join('\n'), more: Math.max(0, more) };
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

type PatchProps = { patch: string; path: string; lineNumbers?: boolean };

export const Patch = ({ patch, path, lineNumbers = true }: PatchProps) => {
  const hex = useHex();
  const colors = useCodeColors('path');

  return (
    <diff
      diff={patch}
      view="unified"
      filetype={path}
      {...colors}
      showLineNumbers={lineNumbers}
      lineNumberFg={hex.muted}
      wrapMode="char"
      contextBg={hex.inputBg}
      addedBg={mix(hex.inputBg, hex.success, 0.17)}
      removedBg={mix(hex.inputBg, hex.error, 0.17)}
      addedSignColor={hex.success}
      removedSignColor={hex.error}
      width="100%"
    />
  );
};

type OutputProps = { presentation: ToolPresentation; failed: boolean; running: boolean };

const Result = ({
  presentation: { source },
  text,
  failed,
  running,
}: OutputProps & { text: string }) => {
  const hex = useHex();

  if (source && 'path' in source && !failed && !running) {
    return <Code text={text} source={source} />;
  }

  if (source || failed) {
    return <TerminalOutput text={text} color={failed ? hex.error : hex.secondary} />;
  }

  return <Prose text={text} quiet />;
};

const Output = (props: OutputProps) => {
  const hex = useHex();
  const { shown, more } = capped(props.presentation.text);

  return (
    <>
      <Result {...props} text={shown} />
      {more > 0 && <text fg={hex.muted}>{`… ${more} more ${more === 1 ? 'line' : 'lines'}`}</text>}
    </>
  );
};

type ToolBodyProps = {
  message: Message;
  presentation: ToolPresentation;
  running: boolean;
};

const Input = ({ presentation }: { presentation: ToolPresentation }) => {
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
      {inputCode && <Code text={capped(inputCode.text).shown} source={inputCode.source} />}
      {fields.map((field) =>
        field.value.includes('\n') ? (
          <Prose key={field.name} text={capped(field.value).shown} quiet />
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

export const ToolBody = ({ message, presentation, running }: ToolBodyProps) => {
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
      <Input presentation={presentation} />
      {edits && (
        <Patch
          patch={edits.patch ?? patchOf(edits.path, edits.changes)}
          path={edits.path}
          lineNumbers={edits.patch !== undefined}
        />
      )}
      {text !== '' && (!edits || failed) && <Output {...{ presentation, failed, running }} />}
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
