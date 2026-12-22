import { TextAttributes } from '@opentui/core';
import type { TextareaRenderable } from '@opentui/core';
import { Code } from '@visor/cli-shared/code/Code';
import { press } from '@visor/cli-shared/components/press';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { keyName } from '@visor/cli-shared/navigation/key-name';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { useEffect, useRef, useState } from 'react';

import { usePaneKeys } from '../keys/keys';
import { useChat, useChatStore } from '../screen/store';

type Choice = { label: string; description?: string };

const NONE = -1;

type QuestionPickerProps = {
  question: string;
  command?: string;
  choices: readonly Choice[];
  own?: { draftKey: string; send: (answer: string) => Promise<unknown> };
  drafting: boolean;
  tall: boolean;
  onPick: (choice: Choice, index: number) => Promise<unknown>;
  onUp: () => void;
};

type OwnAnswerProps = {
  draftKey: string;
  box: React.RefObject<TextareaRenderable | null>;
  number: number;
  focused: boolean;
  onPress: () => void;
};

const OwnAnswer = ({ draftKey, box, number, focused, onPress }: OwnAnswerProps) => {
  const hex = useHex();
  const store = useChatStore();
  const [written] = useState(() => store.getState().drafts[draftKey]);

  useEffect(() => {
    box.current?.gotoBufferEnd();
  }, [box]);

  return (
    <box
      flexDirection="row"
      paddingX={1}
      backgroundColor={focused ? hex.focusBg : undefined}
      onMouseUp={press(onPress)}
    >
      <text fg={hex.blue} attributes={TextAttributes.BOLD} flexShrink={0}>
        {`${number}  `}
      </text>
      <textarea
        ref={box}
        focused={focused}
        initialValue={written}
        placeholder="Something else..."
        placeholderColor={hex.muted}
        textColor={hex.text}
        focusedTextColor={hex.text}
        cursorColor={hex.primary}
        cursorStyle={{ style: 'line', blinking: true }}
        flexGrow={1}
        minHeight={1}
        maxHeight={3}
        onContentChange={() => store.getState().draft(draftKey, box.current?.plainText ?? '')}
      />
    </box>
  );
};

type ChoiceRowProps = {
  choice: Choice;
  number: number;
  lit: boolean;
  tall: boolean;
  onPress: () => void;
};

const ChoiceRow = ({ choice, number, lit, tall, onPress }: ChoiceRowProps) => {
  const hex = useHex();
  const { label, description } = choice;

  return (
    <box
      flexDirection="column"
      paddingX={1}
      backgroundColor={lit ? hex.focusBg : undefined}
      onMouseUp={press(onPress)}
    >
      <text wrapMode="word">
        <span fg={lit ? hex.primary : hex.blue} attributes={TextAttributes.BOLD}>
          {`${number}  `}
        </span>
        <span fg={lit ? hex.primary : hex.text} attributes={TextAttributes.BOLD}>
          {label}
        </span>
        {!tall && description && <span fg={hex.muted}>{`  ${description}`}</span>}
      </text>
      {tall && description && (
        <text fg={hex.muted} paddingLeft={3} wrapMode="word">
          {description}
        </text>
      )}
    </box>
  );
};

type QuestionKeysOptions = Pick<QuestionPickerProps, 'choices' | 'onUp'> & {
  open: boolean;
  selected: number;
  select: (index: number) => void;
  answer: (index: number) => void;
  clear: () => boolean;
};

const useQuestionKeys = ({
  choices,
  open,
  onUp,
  selected,
  select,
  answer,
  clear,
}: QuestionKeysOptions) => {
  const store = useChatStore();
  const last = open ? choices.length : choices.length - 1;
  const writing = open && selected === choices.length;

  const pickKey = (key: string) => {
    const digit = Number(key);

    if (key === 'space') store.getState().setLeader(true);
    else if (digit >= 1 && digit <= choices.length) answer(digit - 1);
    else if (digit === choices.length + 1 && open) select(choices.length);
  };

  usePaneKeys('composer', (event) => {
    const key = keyName(event);

    if (key === 'ctrl+c') return clear();

    if (selected === NONE && key !== 'down') return !event.ctrl && !event.meta;

    if (key === 'return') answer(selected);
    else if (key === 'down' || (!writing && key === 'j')) select(Math.min(last, selected + 1));
    else if (key === 'up' || (!writing && key === 'k')) {
      if (selected === 0) onUp();

      select(Math.max(0, selected - 1));
    } else if (writing || event.ctrl || event.meta) return false;
    else pickKey(key);

    return true;
  });

  return writing;
};

const Asked = ({ question, command }: Pick<QuestionPickerProps, 'question' | 'command'>) => {
  const hex = useHex();

  return (
    <>
      <text fg={hex.text} attributes={TextAttributes.BOLD} wrapMode="word">
        <span fg={hex.info}>{`${icons.question}  `}</span>
        {question}
      </text>
      {command && (
        <box backgroundColor={hex.inputBg}>
          <Code text={command} source={{ language: 'bash' }} />
        </box>
      )}
    </>
  );
};

type AnswerOptions = Pick<QuestionPickerProps, 'choices' | 'own' | 'drafting' | 'onPick' | 'onUp'>;

const useFirstPick = ({ choices, own, drafting }: AnswerOptions) => {
  const store = useChatStore();

  return useState(() => {
    if (own && store.getState().drafts[own.draftKey]) return choices.length;

    return drafting ? NONE : 0;
  });
};

const useAnswer = (options: AnswerOptions) => {
  const { choices, own, onPick, onUp } = options;
  const run = useRun();
  const box = useRef<TextareaRenderable>(null);
  const [selected, select] = useFirstPick(options);
  const [answered, setAnswered] = useState(false);

  const reply = (action: () => Promise<unknown>) => {
    if (answered) return;

    setAnswered(true);
    run(action, () => setAnswered(false));
  };

  const answer = (index: number) => {
    const choice = choices[index];
    const text = box.current?.plainText.trim();

    select(index);

    if (choice) reply(() => onPick(choice, index));
    else if (text && own) reply(() => own.send(text));
  };

  const clear = () => {
    const written = Boolean(box.current?.plainText);

    box.current?.setText('');

    return written;
  };

  const open = own !== undefined;
  const writing = useQuestionKeys({ choices, open, onUp, selected, select, answer, clear });

  return { box, selected, select, answer, writing };
};

export const QuestionPicker = (props: QuestionPickerProps) => {
  const { question, command, choices, own, tall } = props;
  const hex = useHex();
  const write = useChat((state) => state.write);
  const focused = useChat((state) => state.pane === 'composer' && !state.overlay && !state.leader);
  const { box, selected, select, answer, writing } = useAnswer(props);

  return (
    <box
      flexDirection="column"
      flexShrink={0}
      borderStyle="rounded"
      borderColor={focused ? hex.primary : hex.border}
      paddingX={1}
      gap={tall ? 1 : 0}
      onMouseUp={press(write)}
    >
      <Asked question={question} command={command} />
      {selected === NONE && (
        <text fg={hex.info} wrapMode="word">
          Your message is kept for after this. Press ↓ to answer.
        </text>
      )}
      <box flexDirection="column">
        {choices.map((choice, index) => (
          <ChoiceRow
            key={choice.label}
            choice={choice}
            number={index + 1}
            lit={focused && selected === index}
            tall={tall}
            onPress={() => answer(index)}
          />
        ))}
        {own && (
          <OwnAnswer
            draftKey={own.draftKey}
            box={box}
            number={choices.length + 1}
            focused={writing && focused}
            onPress={() => {
              write();
              select(choices.length);
            }}
          />
        )}
      </box>
    </box>
  );
};
