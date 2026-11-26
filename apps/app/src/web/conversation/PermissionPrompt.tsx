import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  PERMISSION_DECLINE,
  type PermissionRequest,
  PermissionRequestSchema,
} from '@visor/shared/agent-access';
import { call } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ShieldQuestion } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { ListBox, ListBoxItem } from 'react-aria-components';

import { conversation, keyed } from '@/web/data/conversations';
import { refreshDashboard } from '@/web/data/update-dashboard';

import './assets/question.css';

const DECLINE_KEY = 'decline';
const OPTION_PREFIX = 'option:';

type PromptProps = { ticketKey: string; children?: ReactNode };

const Asked = ({
  ticketKey,
  permission,
  children,
}: PromptProps & { permission: PermissionRequest }) => {
  const heading = useId();
  const client = useQueryClient();

  const answer = useMutation({
    retry: false,
    mutationFn: (optionId?: string) =>
      call(
        conversation.permission.$post({
          ...keyed(ticketKey),
          json: { id: permission.id, ...(optionId ? { optionId } : {}) },
        }),
      ),
    onSettled: () => refreshDashboard(client, { conversation: ticketKey, streamed: true }),
  });

  const options = [
    ...permission.options.map(({ id, label }) => ({ id: `${OPTION_PREFIX}${id}`, label })),
    { id: DECLINE_KEY, label: PERMISSION_DECLINE },
  ];

  return (
    <div className="composer question-prompt" {...{ [VIM.pane]: true }}>
      <div className="question-heading">
        <ShieldQuestion size={18} aria-hidden="true" />
        <h3 id={heading}>{permission.title}</h3>
      </div>
      <ListBox
        aria-labelledby={heading}
        className="question-options"
        items={options}
        selectionMode="none"
        disabledKeys={answer.isPending ? options.map(({ id }) => id) : []}
        autoFocus="first"
        onAction={(key) => {
          const value = String(key);

          answer.mutate(value === DECLINE_KEY ? undefined : value.slice(OPTION_PREFIX.length));
        }}
      >
        {(option) => (
          <ListBoxItem className="question-option" textValue={option.label}>
            <span>
              <strong>{option.label}</strong>
            </span>
          </ListBoxItem>
        )}
      </ListBox>
      {answer.error && <ErrorNotice>{answer.error.message}</ErrorNotice>}
      {children && <div className="composer-toolbar">{children}</div>}
    </div>
  );
};

export const PermissionPrompt = ({
  permission,
  ...props
}: PromptProps & { permission: unknown }) => {
  const request = PermissionRequestSchema.safeParse(permission);

  return request.success && <Asked key={request.data.id} {...props} permission={request.data} />;
};
