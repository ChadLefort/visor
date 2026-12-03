import type { onDraftSubmit } from '@visor/ui/forms/form';
import { useId } from 'react';
import type { FC, ReactNode } from 'react';
import { Form } from 'react-aria-components';

export type ConnectorForm = { onSubmit: ReturnType<typeof onDraftSubmit>; canSave: boolean };

type ConnectorSectionProps = {
  name: string;
  icon: ReactNode;
  state: 'on' | 'off' | 'error';
  status: string;
  description: ReactNode;
  facts?: string[];
  problem?: string;
  form?: ConnectorForm;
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
  form,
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
      {form ? (
        <Form className="connector-fields" onSubmit={form.onSubmit}>
          {children}
          {/* oxlint-disable-next-line visor/comments */}
          {/* A form with several fields submits on Enter only through a submit button. */}
          <button type="submit" hidden disabled={!form.canSave} />
        </Form>
      ) : (
        <div className="connector-fields">{children}</div>
      )}
    </section>
  );
};
