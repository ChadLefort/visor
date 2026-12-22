import { pathToFiletype } from '@opentui/core';
import { mix } from '@visor/cli-shared/theme/blend';
import { useHex } from '@visor/cli-shared/theme/colors';
import { useMarkdownSyntaxStyle } from '@visor/cli-shared/theme/markdown';
import type { Message } from '@visor/shared/chats/transcript';
import { withoutTerminalColors } from '@visor/shared/terminal/terminal-colors';
import type { ToolPresentation } from '@visor/shared/transcript/tool-presentation';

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
  const syntaxStyle = useMarkdownSyntaxStyle();

  return (
    <diff
      diff={patch}
      view="unified"
      filetype={pathToFiletype(path)}
      syntaxStyle={syntaxStyle}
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

const Output = ({ presentation, failed }: { presentation: ToolPresentation; failed: boolean }) => {
  const hex = useHex();
  const syntaxStyle = useMarkdownSyntaxStyle();
  const { shown, more } = capped(withoutTerminalColors(presentation.text));
  const { source } = presentation;

  return (
    <>
      {source && 'path' in source ? (
        <code content={shown} filetype={pathToFiletype(source.path)} syntaxStyle={syntaxStyle} />
      ) : (
        <text fg={failed ? hex.error : hex.secondary} wrapMode="word">
          {shown}
        </text>
      )}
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
      {command?.folder && <text fg={hex.muted}>{`in ${command.folder}`}</text>}
      {command && command.text.includes('\n') && <text fg={hex.text}>{command.text}</text>}
      {inputCode && <text fg={hex.info}>{capped(inputCode.text).shown}</text>}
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
      {text !== '' && (!edits || failed) && <Output presentation={presentation} failed={failed} />}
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
