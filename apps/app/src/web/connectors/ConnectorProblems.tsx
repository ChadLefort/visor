import type { ConnectorId } from '@visor/shared/integrations/connector-words';
import { AlertCircle } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { Button } from 'react-aria-components';

import { useConnectorProblems } from './connector-hooks';

import './assets/connectors.css';

type ConnectorProblemProps = { onFix: () => void; children: ReactNode };

export const ConnectorProblem: FC<ConnectorProblemProps> = ({ onFix, children }) => (
  <div className="notice notice-error connector-problem" role="alert">
    <AlertCircle size={18} aria-hidden="true" />
    <div>{children}</div>
    <Button className="button" onPress={onFix}>
      Fix it
    </Button>
  </div>
);

type ConnectorProblemsProps<K extends ConnectorId> = {
  connectors: readonly K[];
  onOpen: (connector: K) => void;
};

export const ConnectorProblems = <K extends ConnectorId>({
  connectors,
  onOpen,
}: ConnectorProblemsProps<K>) =>
  useConnectorProblems(connectors).map(({ connector, reason }) => (
    <ConnectorProblem key={connector} onFix={() => onOpen(connector)}>
      {reason}
    </ConnectorProblem>
  ));
