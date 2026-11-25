import { useQuery } from '@tanstack/react-query';
import type { ErrorReportsStatus } from '@visor/shared/error-reports';
import { errorText } from '@visor/ui/api';
import { CopyButton } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import type { FC } from 'react';
import { Switch } from 'react-aria-components';

import { errorReportsOptions } from '@/web/error-reports/data';
import { CodeOutput } from '@/web/shared/markdown/CodeOutput';

import type { SettingsGroupProps } from './draft';
import { turnFailure, useSettingChanges } from './setting-changes';

const CONTAINS = [
  "The error's message, with file names, paths, links, quoted text and secrets taken out",
  "The stack trace, from Visor's own code",
  "Visor's version and build",
  'Your operating system, and your browser on the web',
  'For each agent run, its model and provider, how long it took, whether it failed, and the name of each tool it called, except for tools from MCP servers, which are only called "mcp"',
];

const NEVER_CONTAINS = [
  'Your code, file contents, prompts or chat messages',
  'What agents were asked, what they answered, tool arguments, tool results or token counts',
  'Paths to your files and folders',
  'Your IP address or who you are',
  'Usage analytics',
  'Session recordings or screenshots',
];

// Either line in a shell profile keeps reports off on that machine, whatever the switch says.
const OFF_LINES = ['export DO_NOT_TRACK=1', 'export DISABLE_ERROR_REPORTING=1'];

const switchNote = (status: ErrorReportsStatus | undefined) => {
  if (status?.state === 'unavailable')
    return "This build of Visor has no Sentry address, so it can't send reports.";

  if (status?.state === 'blocked')
    return `${status.variable} is set in the environment Visor runs in, so reports stay off. Remove it and restart Visor to turn them on.`;

  return 'Turn it off any time and Visor stops sending right away.';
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

// A switch on its own, so it saves the moment it changes, like the other switches. The server says
// whether reports can run here, since a build without a Sentry address or a variable in the
// environment overrules it.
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
      <Switch
        className="switch"
        name="errorReports"
        data-setting-id="errorReports"
        isSelected={available && value.errorReports === true}
        onChange={(on) =>
          changes.set('errorReports', on || undefined, turnFailure(on, 'error reports'))
        }
        isDisabled={disabled || !available}
        data-setting-field
      >
        <span className="settings-switch-label" data-setting-label>
          <strong>Send error reports</strong>
          <span>{switchNote(status)}</span>
        </span>
        <span className="switch-track" aria-hidden="true" />
      </Switch>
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
      <Facts title="A report has" items={CONTAINS} />
      <Facts title="A report never has" items={NEVER_CONTAINS} />
    </fieldset>
  );
};
