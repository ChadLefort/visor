import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { QueryKey } from '@tanstack/react-query';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { LoaderCircle, TriangleAlert } from 'lucide-react';
import type { FC } from 'react';
import { SwitchButton, SwitchField } from 'react-aria-components';

import type { ControlState } from '../protocol';
import { errorMessage, request } from './state';

const useAgentControl = (tabId: number, queryKey: QueryKey, state: ControlState) => {
  const client = useQueryClient();

  const control = useMutation({
    retry: false,
    mutationFn: async (enabled: boolean) => {
      await request({ action: 'set-control', tabId, enabled });
    },
    // Refetch authority rather than letting a late enable reply overwrite a newer disconnect.
    onSettled: () => client.invalidateQueries({ queryKey, exact: true }),
  });

  return {
    enabled: control.isPending ? (control.variables ?? state.enabled) : state.enabled,
    changing: control.isPending || state.status === 'connecting',
    error: control.error ?? state.error,
    set: control.mutate,
  };
};

type ControlOnProps = { conversation: string; host: string; working: boolean };

const ControlOn: FC<ControlOnProps> = ({ conversation, host, working }) => (
  <>
    <p className="control-on" role="status">
      <TriangleAlert size={18} aria-hidden="true" />
      <span>
        On: <strong>{conversation}</strong> can click, type and submit on{' '}
        <span className="mono">{host}</span>
      </span>
    </p>
    {working && (
      <p className="pending" role="status">
        <LoaderCircle size={16} className="spin" aria-hidden="true" />
        Agent is using this tab…
      </p>
    )}
  </>
);

type AgentControlProps = {
  tabId: number;
  queryKey: QueryKey;
  state: ControlState;
  conversation: string;
  host: string;
};

export const AgentControl: FC<AgentControlProps> = ({ tabId, queryKey, state, ...target }) => {
  const { enabled, changing, error, set } = useAgentControl(tabId, queryKey, state);

  return (
    <section className="agent-control" aria-label="Agent control">
      <SwitchField isSelected={enabled} onChange={set}>
        <SwitchButton className="switch">
          <span className="agent-control-copy">
            <strong>Allow agent control</strong>
            {!enabled && (
              <span className="secondary">Let this conversation click, type and submit forms.</span>
            )}
          </span>
          <span className="switch-track" aria-hidden="true" />
        </SwitchButton>
      </SwitchField>
      {changing && (
        <p className="pending" role="status">
          <LoaderCircle size={16} className="spin" aria-hidden="true" />
          {enabled ? 'Connecting agent…' : 'Disconnecting agent…'}
        </p>
      )}
      {enabled && !changing && <ControlOn {...target} working={state.status === 'working'} />}
      {error && <ErrorNotice>{errorMessage(error)}</ErrorNotice>}
    </section>
  );
};
