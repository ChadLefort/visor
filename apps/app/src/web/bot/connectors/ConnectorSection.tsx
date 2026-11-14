import { type FC, type ReactNode, useId } from 'react';

type ConnectorSectionProps = {
  name: string;
  icon: ReactNode;
  state: 'on' | 'off' | 'error';
  status: string;
  description: ReactNode;
  facts?: string[];
  /** Why it isn't connected, in the service's own words. */
  problem?: string;
  children: ReactNode;
};

export const ConnectorSection: FC<ConnectorSectionProps> = ({
  name,
  icon,
  state,
  status,
  description,
  facts = [],
  problem,
  children,
}) => {
  const title = useId();

  return (
    <section className="bot-card connector" data-state={state} aria-labelledby={title}>
      <header className="connector-header">
        <span className="connector-icon" aria-hidden="true">
          {icon}
        </span>
        <h3 id={title}>{name}</h3>
        <span className="connector-status">
          <span className="connector-dot" aria-hidden="true" />
          {status}
        </span>
      </header>
      <p className="connector-description">{description}</p>
      {problem && <p className="connector-problem">{problem}</p>}
      {facts.length > 0 && (
        <ul className="bot-facts" aria-label={`${name} details`}>
          {facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
      )}
      <div className="connector-fields">{children}</div>
    </section>
  );
};
