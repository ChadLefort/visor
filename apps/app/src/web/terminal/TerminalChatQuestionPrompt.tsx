import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/messages';
import {
  encodeQuestionAnswers,
  type TerminalChatKeyStep,
  type TerminalChatQuestion,
  type TerminalChatQuestionAnswer,
  type TerminalChatQuestionItem,
  type TerminalChatQuestionOption,
} from '@visor/shared/terminal-chat';
import { errorText } from '@visor/ui/api';
import { Button, Input } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ArrowUp, Check, MessageCircleQuestion } from 'lucide-react';
import { type FC, type KeyboardEvent, useId, useState } from 'react';
import { Checkbox, Form, ListBox, ListBoxItem, TextField } from 'react-aria-components';

import '@/web/conversation/assets/question.css';
import '@/web/settings/assets/checkbox.css';

import { sendTerminalKeySteps } from './api';
import { terminalChatStatusKey } from './useTerminalChat';

type OptionBodyProps = { index: number; option: TerminalChatQuestionOption };

const OptionBody: FC<OptionBodyProps> = ({ index, option }) => (
  <>
    <kbd>{index + 1}</kbd>
    <span>
      <strong>{option.label}</strong>
      {option.description && <small>{option.description}</small>}
    </span>
  </>
);

type SingleSelectOptionsProps = {
  headingId: string;
  item: TerminalChatQuestionItem;
  disabled: boolean;
  onPick: (index: number) => void;
};

const SingleSelectOptions: FC<SingleSelectOptionsProps> = ({
  headingId,
  item,
  disabled,
  onPick,
}) => (
  <ListBox
    aria-labelledby={headingId}
    className="question-options"
    items={item.options.map((option, index) => ({ ...option, id: index }))}
    selectionMode="none"
    disabledKeys={disabled ? item.options.map((_option, index) => index) : []}
    autoFocus="first"
    onAction={(key) => onPick(Number(key))}
  >
    {(option) => (
      <ListBoxItem className="question-option" textValue={option.label}>
        <OptionBody index={option.id} option={option} />
      </ListBoxItem>
    )}
  </ListBox>
);

type MultiSelectOptionsProps = {
  headingId: string;
  item: TerminalChatQuestionItem;
  selected: readonly number[];
  disabled: boolean;
  onToggle: (index: number) => void;
};

const MultiSelectOptions: FC<MultiSelectOptionsProps> = ({
  headingId,
  item,
  selected,
  disabled,
  onToggle,
}) => (
  <div className="question-options" role="group" aria-labelledby={headingId}>
    {item.options.map((option, index) => (
      <Checkbox
        key={option.label}
        className="question-option settings-checkbox"
        isSelected={selected.includes(index)}
        isDisabled={disabled}
        onChange={() => onToggle(index)}
      >
        <span className="settings-check-indicator" aria-hidden="true">
          <Check size={14} />
        </span>
        <OptionBody index={index} option={option} />
      </Checkbox>
    ))}
  </div>
);

type CustomAnswerRowProps = {
  number: number;
  value: string;
  disabled: boolean;
  isLast: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
};

const CustomAnswerRow: FC<CustomAnswerRowProps> = ({
  number,
  value,
  disabled,
  isLast,
  onChange,
  onSubmit,
}) => (
  <Form
    className="question-custom"
    onSubmit={(event) => {
      event.preventDefault();
      onSubmit();
    }}
  >
    <kbd>{number}</kbd>
    <TextField
      aria-label="Your own answer"
      value={value}
      onChange={onChange}
      isDisabled={disabled}
      maxLength={MAX_MESSAGE_LENGTH}
    >
      <Input placeholder="Something else…" />
    </TextField>
    <Button
      className="button button-primary terminal-chat-send"
      type="submit"
      isDisabled={disabled || !value.trim()}
      aria-label={isLast ? 'Send answer' : 'Next question'}
    >
      <ArrowUp size={16} aria-hidden="true" />
    </Button>
  </Form>
);

type QuestionHeadingProps = {
  headingId: string;
  step: number;
  total: number;
  header?: string;
  question: string;
};

const QuestionHeading: FC<QuestionHeadingProps> = ({
  headingId,
  step,
  total,
  header,
  question,
}) => (
  <div className="question-heading">
    <MessageCircleQuestion size={18} aria-hidden="true" />
    <div className="terminal-chat-question-title">
      {(total > 1 || header) && (
        <div className="terminal-chat-question-meta">
          {total > 1 && (
            <span className="badge">
              Question {step + 1} of {total}
            </span>
          )}
          {header && <span className="badge">{header}</span>}
        </div>
      )}
      <h3 id={headingId}>{question}</h3>
    </div>
  </div>
);

const shortcutOptionIndex = (event: KeyboardEvent, optionCount: number) => {
  if (event.target instanceof HTMLInputElement || event.metaKey || event.ctrlKey || event.altKey)
    return -1;

  const index = Number(event.key) - 1;

  return Number.isInteger(index) && index >= 0 && index < optionCount ? index : -1;
};

const useQuestionPromptState = (
  terminalId: string,
  question: TerminalChatQuestion,
  onSent: () => void,
) => {
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<TerminalChatQuestionAnswer[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [custom, setCustom] = useState('');

  const submit = useMutation({
    retry: false,
    mutationFn: (steps: readonly TerminalChatKeyStep[]) => sendTerminalKeySteps(terminalId, steps),
    onSuccess: onSent,
    onSettled: () =>
      void queryClient.invalidateQueries({ queryKey: terminalChatStatusKey(terminalId) }),
  });

  const total = question.questions.length;
  const item = question.questions[step] ?? question.questions[0]!;
  const isLast = step >= total - 1;
  const multiSelect = Boolean(item.multiSelect);

  const commitAnswer = (answer: TerminalChatQuestionAnswer) => {
    if (submit.isPending) return;

    const nextAnswers = [...answers, answer];

    if (!isLast) {
      setAnswers(nextAnswers);
      setStep(step + 1);
      setSelected([]);
      setCustom('');

      return;
    }

    const steps = encodeQuestionAnswers(question, nextAnswers);

    if (steps.length > 0) submit.mutate(steps);
  };

  const toggleIndex = (index: number) => {
    setSelected((current) =>
      current.includes(index)
        ? current.filter((itemIndex) => itemIndex !== index)
        : [...current, index],
    );
  };

  return {
    step,
    total,
    item,
    isLast,
    multiSelect,
    selected,
    custom,
    setCustom,
    submit,
    commitAnswer,
    toggleIndex,
  };
};

type TerminalChatQuestionPromptProps = {
  terminalId: string;
  question: TerminalChatQuestion;
  onSent: () => void;
};

export const TerminalChatQuestionPrompt: FC<TerminalChatQuestionPromptProps> = ({
  terminalId,
  question,
  onSent,
}) => {
  const headingId = useId();
  const state = useQuestionPromptState(terminalId, question, onSent);
  const { item, isLast, multiSelect, selected, custom, submit } = state;

  const onKeyDown = (event: KeyboardEvent) => {
    const index = shortcutOptionIndex(event, item.options.length);

    if (index < 0) return;

    event.preventDefault();

    if (multiSelect) state.toggleIndex(index);
    else state.commitAnswer({ selectedIndices: [index] });
  };

  const submitAnswer = (allowEmptyCustom: boolean) => {
    const trimmed = custom.trim();

    if (!trimmed && (!allowEmptyCustom || selected.length === 0)) return;

    state.commitAnswer({
      selectedIndices: multiSelect ? selected : [],
      ...(trimmed ? { customText: trimmed } : {}),
    });
  };

  return (
    <div className="terminal-chat-composer-wrap">
      {/* oxlint-disable-next-line react-doctor/no-static-element-interactions -- Delegated number-key shortcuts for the options inside; the div takes no focus itself. */}
      <div
        className="composer question-prompt terminal-chat-question"
        {...{ [VIM.pane]: true }}
        onKeyDown={onKeyDown}
      >
        <QuestionHeading
          headingId={headingId}
          step={state.step}
          total={state.total}
          header={item.header}
          question={item.question}
        />
        {item.options.length > 0 &&
          (multiSelect ? (
            <MultiSelectOptions
              headingId={headingId}
              item={item}
              selected={selected}
              disabled={submit.isPending}
              onToggle={state.toggleIndex}
            />
          ) : (
            <SingleSelectOptions
              headingId={headingId}
              item={item}
              disabled={submit.isPending}
              onPick={(index) => state.commitAnswer({ selectedIndices: [index] })}
            />
          ))}
        <CustomAnswerRow
          number={item.options.length + 1}
          value={custom}
          disabled={submit.isPending}
          isLast={isLast}
          onChange={state.setCustom}
          onSubmit={() => submitAnswer(false)}
        />
        {multiSelect && (
          <div className="terminal-chat-question-actions">
            <Button
              className="button button-primary"
              isDisabled={submit.isPending || (selected.length === 0 && !custom.trim())}
              onPress={() => submitAnswer(true)}
            >
              {isLast ? 'Submit' : 'Next'}
            </Button>
          </div>
        )}
        {submit.error && <ErrorNotice>{errorText(submit.error)}</ErrorNotice>}
      </div>
    </div>
  );
};
