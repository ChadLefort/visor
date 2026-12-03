import { useQuery } from '@tanstack/react-query';
import {
  ERROR_REPORT_FACTS,
  REPORTING_OFF_VARIABLES,
} from '@visor/shared/error-reports/error-reports';
import type { ErrorReportsStatus } from '@visor/shared/error-reports/error-reports';
import { errorText } from '@visor/ui/api';
import { CopyButton } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import type { FC } from 'react';
import { SwitchButton, SwitchField } from 'react-aria-components';

import { errorReportsOptions } from '~/web/error-reports/data';
import { CodeOutput } from '~/web/shared/markdown/CodeOutput';

import type { SettingsGroupProps } from './draft';
import { turnFailure, useSettingChanges } from './setting-changes';

const OFF_LINES = REPORTING_OFF_VARIABLES.map((variable) => `export ${variable}=1`);

const switchNote = (status: ErrorReportsStatus | undefined) => {
  if (status?.state === 'unavailable') return ERROR_REPORT_FACTS.unavailable;

  if (status?.state === 'blocked') {
    return ERROR_REPORT_FACTS.blocked.replace('{variable}', status.variable);
  }

  return ERROR_REPORT_FACTS.canStop;
};

const Facts: FC<{ title: string; items: readonly string[] }> = ({ title, items }) => (
  <div className="settings-subsection">
    <h3>{title}</h3>
    <ul className="settings-facts">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  </div>
);

export const ErrorReportSettings: FC<Pick<SettingsGroupProps, 'value' | 'disabled'>> = ({
  value,
  disabled,
}) => {
  const changes = useSettingChanges();
  const { data: status, error } = useQuery(errorReportsOptions);
  const available = status?.state === 'off' || status?.state === 'on';

  return (
    <fieldset className="settings-section">
      <legend>Error reports</legend>
      <p className="settings-section-description">
        Off until you turn it on. When it's on, Visor sends a report to Sentry (sentry.io) each time
        it hits an error or crashes.
      </p>
      {error && <ErrorNotice>{errorText(error)}</ErrorNotice>}
      <SwitchField
        name="errorReports"
        isSelected={available && value.errorReports === true}
        onChange={(on) =>
          changes.set('errorReports', on || undefined, turnFailure(on, 'error reports'))
        }
        isDisabled={disabled || !available}
      >
        <SwitchButton className="switch" data-setting-id="errorReports" data-setting-field>
          <span className="settings-switch-label" data-setting-label>
            <strong>Send error reports</strong>
            <span>{switchNote(status)}</span>
          </span>
          <span className="switch-track" aria-hidden="true" />
        </SwitchButton>
      </SwitchField>
      <div className="settings-subsection">
        <p className="settings-section-description">
          To keep reports off on a machine whatever this switch says, add either line to your shell
          profile, such as ~/.zshrc, then restart Visor.
        </p>
        {OFF_LINES.map((line) => (
          <div className="settings-command" key={line}>
            <CodeOutput text={line} language="bash" />
            <CopyButton label="Copy line" value={line} />
          </div>
        ))}
      </div>
      <Facts title="A report has" items={ERROR_REPORT_FACTS.has} />
      <Facts title="A report never has" items={ERROR_REPORT_FACTS.never} />
    </fieldset>
  );
};
