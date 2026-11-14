import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/messages';
import { call } from '@visor/ui/api';
import { Button, Input, Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { VIM_ATTRIBUTE as VIM, VIM_SELECTOR } from '@visor/ui/vim/dom';
import { ArrowUp, MessageCircleQuestion } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { Form, ListBox, ListBoxItem, TextField } from 'react-aria-components';

import { useSession } from '@/web/auth/queries';
import { conversation, keyed } from '@/web/data/conversations';
import { refreshDashboard } from '@/web/data/update-dashboard';

import type { Question } from './presentation';
import './assets/question.css';

const useAnswer = (ticketKey: string) => {
  // One id per question, so a retried answer is delivered once.
  const [requestId] = useState(() => crypto.randomUUID());
  const client = useQueryClient();
  const session = useSession();
  const authenticated = session.data?.authenticated === true;

  const answer = useMutation({
    retry: false,
    mutationFn: (content: string) =>
      call(
        conversation.messages.$post({
          ...keyed(ticketKey),
          json: { content, requestId, images: [] },
        }),
      ),
    onSettled: () => {
      void refreshDashboard(client, { conversation: ticketKey, streamed: true });
    },
  });

  const disabled = answer.isPending || !authenticated;

  const send = (content: string) => {
    if (content && !disabled) answer.mutate(content);
  };

  return { error: answer.error, disabled, send };
};

// Takes the composer's place while the agent waits on an answer: pick an option, press its
// number, or type another answer in the last row.
export const QuestionPrompt = ({
  ticketKey,
  question,
  children,
}: {
  ticketKey: string;
  question: Question;
  children?: ReactNode;
}) => {
  const heading = useId();
  const { error, disabled, send } = useAnswer(ticketKey);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLInputElement || event.metaKey || event.ctrlKey) return;

    const option = question.options[Number(event.key) - 1];

    if (option) {
      event.preventDefault();
      send(option.label);
    }
  };

  return (
    // oxlint-disable-next-line react-doctor/no-static-element-interactions -- Delegated number-key shortcuts for the options inside; the div takes no focus itself.
    <div className="composer question-prompt" {...{ [VIM.pane]: true }} onKeyDown={onKeyDown}>
      <div className="question-heading">
        <MessageCircleQuestion size={18} aria-hidden="true" />
        <h3 id={heading}>{question.question}</h3>
      </div>
      <ListBox
        aria-labelledby={heading}
        className="question-options"
        items={question.options.map((option, index) => ({ ...option, id: index }))}
        selectionMode="none"
        disabledKeys={disabled ? question.options.map((_option, index) => index) : []}
        autoFocus="first"
        onAction={(index) => send(question.options[Number(index)]?.label ?? '')}
      >
        {(option) => (
          <ListBoxItem className="question-option" textValue={option.label}>
            <kbd>{option.id + 1}</kbd>
            <span>
              <strong>{option.label}</strong>
              {option.description && <small>{option.description}</small>}
            </span>
          </ListBoxItem>
        )}
      </ListBox>
      <CustomAnswer number={question.options.length + 1} disabled={disabled} onSend={send} />
      {error && <ErrorNotice>{error.message}</ErrorNotice>}
      {children && <div className="composer-toolbar">{children}</div>}
    </div>
  );
};

type CustomAnswerProps = { number: number; disabled: boolean; onSend: (content: string) => void };

const CustomAnswer = ({ number, disabled, onSend }: CustomAnswerProps) => {
  const [custom, setCustom] = useState('');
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
        onSend(custom.trim());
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
          aria-label="Send answer"
        >
          <ArrowUp size={20} />
        </Button>
        <Tooltip>Send answer</Tooltip>
      </TooltipTrigger>
    </Form>
  );
};
