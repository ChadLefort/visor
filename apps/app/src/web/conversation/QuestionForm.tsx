import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import { Input, Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { VIM_ATTRIBUTE as VIM, VIM_SELECTOR } from '@visor/ui/vim/dom';
import { ArrowUp, Check, MessageCircleQuestion, ShieldAlert } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { FC, KeyboardEvent, ReactNode } from 'react';
import {
  Button,
  CheckboxButton,
  CheckboxField,
  Form,
  ListBox,
  ListBoxItem,
  TextField,
} from 'react-aria-components';

import { useUnsentText } from '~/web/shared/unsent-text/unsent-text';

import './assets/question.css';
import '@visor/ui/controls/assets/checkbox.css';

type QuestionFormItem = {
  question: string;
  header?: string;
  multiSelect?: boolean;
  options: readonly { label: string; description?: string }[];
  command?: string;
};

type QuestionFormAnswer = { selectedIndices: number[]; customText?: string };

type QuestionFormProps = {
  id: string;
  items: readonly QuestionFormItem[];
  disabled: boolean;
  error?: string;
  onSubmit: (answers: QuestionFormAnswer[]) => void;
  className?: string;
  children?: ReactNode;
};

const useQuestionSteps = (
  items: readonly QuestionFormItem[],
  disabled: boolean,
  onSubmit: (answers: QuestionFormAnswer[]) => void,
) => {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<QuestionFormAnswer[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const last = step >= items.length - 1;

  const commit = (answer: QuestionFormAnswer) => {
    if (disabled) return;

    const next = [...answers, answer];

    if (last) {
      onSubmit(next);

      return;
    }

    setAnswers(next);
    setStep(step + 1);
    setSelected([]);
  };

  const toggle = (index: number) =>
    setSelected((current) =>
      current.includes(index) ? current.filter((chosen) => chosen !== index) : [...current, index],
    );

  return { step, item: items[step] ?? items[0], last, selected, commit, toggle };
};

export const QuestionForm: FC<QuestionFormProps> = ({
  id,
  items,
  disabled,
  error,
  onSubmit,
  className,
  children,
}) => {
  const heading = useId();

  const { step, item, last, selected, commit, toggle } = useQuestionSteps(
    items,
    disabled,
    onSubmit,
  );

  if (!item) return null;

  const multiSelect = Boolean(item.multiSelect);

  const onKeyDown = (event: KeyboardEvent) => {
    if (
      event.target instanceof HTMLInputElement ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey
    ) {
      return;
    }

    const index = Number(event.key) - 1;

    if (!Number.isInteger(index) || index < 0 || index >= item.options.length) return;

    event.preventDefault();

    if (multiSelect) toggle(index);
    else commit({ selectedIndices: [index] });
  };

  return (
    // oxlint-disable-next-line react-doctor/no-static-element-interactions -- Delegated number-key shortcuts for the options inside; the div takes no focus itself.
    <div
      className={['composer', 'question-prompt', item.command && 'question-permission', className]
        .filter(Boolean)
        .join(' ')}
      {...{ [VIM.pane]: true }}
      onKeyDown={onKeyDown}
    >
      <QuestionHeading id={heading} item={item} step={step} total={items.length} />
      {item.command && <QuestionCommand key={item.command} command={item.command} />}
      <QuestionOptions
        heading={heading}
        item={item}
        selected={selected}
        disabled={disabled}
        onPick={(index) => commit({ selectedIndices: [index] })}
        onToggle={toggle}
      />
      <CustomAnswer
        key={step}
        id={`${id}:${step}`}
        number={item.options.length + 1}
        disabled={disabled}
        label={last ? 'Send answer' : 'Next question'}
        onSend={(customText) =>
          commit({ selectedIndices: multiSelect ? selected : [], customText })
        }
      />
      {multiSelect && (
        <div className="question-actions">
          <Button
            className="button button-primary"
            isDisabled={disabled || selected.length === 0}
            onPress={() => commit({ selectedIndices: selected })}
          >
            {last ? 'Submit' : 'Next'}
          </Button>
        </div>
      )}
      {error && <ErrorNotice>{error}</ErrorNotice>}
      {children && <div className="composer-toolbar">{children}</div>}
    </div>
  );
};

type QuestionHeadingProps = { id: string; item: QuestionFormItem; step: number; total: number };

const QuestionHeading: FC<QuestionHeadingProps> = ({ id, item, step, total }) => (
  <div className="question-heading">
    {item.command ? (
      <ShieldAlert size={18} aria-hidden="true" />
    ) : (
      <MessageCircleQuestion size={18} aria-hidden="true" />
    )}
    <div className="question-title">
      {(total > 1 || item.header) && (
        <div className="question-meta">
          {total > 1 && (
            <span className="badge">
              Question {step + 1} of {total}
            </span>
          )}
          {item.header && <span className="badge">{item.header}</span>}
        </div>
      )}
      <h3 id={id}>{item.question}</h3>
    </div>
  </div>
);

export const QuestionCommand: FC<{ command: string }> = ({ command }) => {
  const block = useRef<HTMLPreElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [clipped, setClipped] = useState(false);

  useEffect(() => {
    const element = block.current;

    if (!element) return;

    const observer = new ResizeObserver(() =>
      setClipped(element.scrollHeight > element.clientHeight),
    );

    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  return (
    <div
      className="question-command"
      data-expanded={expanded || undefined}
      data-clipped={(clipped && !expanded) || undefined}
    >
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- A scrolled command takes focus so the keyboard can scroll it. */}
      <pre ref={block} role="region" tabIndex={0} aria-label="Command to run">
        {command}
      </pre>
      {(clipped || expanded) && (
        <Button
          className="question-command-toggle"
          aria-expanded={expanded}
          onPress={() => setExpanded(!expanded)}
        >
          {expanded ? 'Show less' : 'Show full command'}
        </Button>
      )}
    </div>
  );
};

type QuestionOptionsProps = {
  heading: string;
  item: QuestionFormItem;
  selected: readonly number[];
  disabled: boolean;
  onPick: (index: number) => void;
  onToggle: (index: number) => void;
};

const QuestionOptions: FC<QuestionOptionsProps> = ({
  heading,
  item,
  selected,
  disabled,
  onPick,
  onToggle,
}) =>
  item.multiSelect ? (
    <div className="question-options" role="group" aria-labelledby={heading}>
      {item.options.map((option, index) => (
        <CheckboxField
          key={option.label}
          isSelected={selected.includes(index)}
          isDisabled={disabled}
          onChange={() => onToggle(index)}
        >
          <CheckboxButton className="question-option checkbox">
            <span className="checkbox-indicator" aria-hidden="true">
              <Check size={14} />
            </span>
            <OptionBody number={index + 1} option={option} />
          </CheckboxButton>
        </CheckboxField>
      ))}
    </div>
  ) : (
    <ListBox
      aria-labelledby={heading}
      className="question-options"
      items={item.options.map((option, index) => ({ ...option, id: index }))}
      selectionMode="none"
      disabledKeys={disabled ? item.options.map((_option, index) => index) : []}
      autoFocus="first"
      onAction={(index) => onPick(Number(index))}
    >
      {(option) => (
        <ListBoxItem className="question-option" textValue={option.label}>
          <OptionBody number={option.id + 1} option={option} />
        </ListBoxItem>
      )}
    </ListBox>
  );

type OptionBodyProps = { number: number; option: { label: string; description?: string } };

const OptionBody: FC<OptionBodyProps> = ({ number, option }) => (
  <>
    <kbd>{number}</kbd>
    <span>
      <strong>{option.label}</strong>
      {option.description && <small>{option.description}</small>}
    </span>
  </>
);

type CustomAnswerProps = {
  id: string;
  number: number;
  disabled: boolean;
  label: string;
  onSend: (content: string) => void;
};

const CustomAnswer: FC<CustomAnswerProps> = ({ id, number, disabled, label, onSend }) => {
  const [custom, setCustom] = useUnsentText(`answer:${id}`);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const field = input.current;
    const scroller = field?.closest(VIM_SELECTOR.pane);

    if (!field || !scroller) return;

    // The keyboard shrinks this area after the browser's initial focus scroll.
    const observer = new ResizeObserver(() => {
      if (document.activeElement === field) {
        field.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      }
    });

    observer.observe(scroller);

    return () => observer.disconnect();
  }, []);

  return (
    <Form
      className="question-custom"
      onSubmit={(event) => {
        event.preventDefault();

        if (custom.trim()) onSend(custom.trim());
      }}
    >
      <kbd>{number}</kbd>
      <TextField
        aria-label="Your own answer"
        value={custom}
        onChange={setCustom}
        isDisabled={disabled}
        maxLength={MAX_MESSAGE_LENGTH}
      >
        <Input ref={input} placeholder="Something else…" />
      </TextField>
      <TooltipTrigger>
        <Button
          className="send-button"
          type="submit"
          isDisabled={disabled || !custom.trim()}
          aria-label={label}
        >
          <ArrowUp size={20} />
        </Button>
        <Tooltip>{label}</Tooltip>
      </TooltipTrigger>
    </Form>
  );
};
