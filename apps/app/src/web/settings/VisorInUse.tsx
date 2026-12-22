import { useQuery } from '@tanstack/react-query';
import { CLI_OFFERS, CLI_SOURCES, cliName, cliProblem } from '@visor/shared/cli/cli-capabilities';
import type { CliCapabilities } from '@visor/shared/cli/cli-capabilities';
import { SquareTerminal } from 'lucide-react';
import { useId } from 'react';
import type { FC } from 'react';

import type { CliInUse } from '~/server/cli/executable';
import { installedToolsOptions } from '~/web/data/installed-tools';

import { VisorInUseBones } from './ProjectSkeleton';
import { SettingsPanel } from './SettingsPanel';

const homeShortened = (path: string) => path.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, '~');

const CliPath: FC<{ path: string }> = ({ path }) => {
  const short = homeShortened(path);
  const cut = short.lastIndexOf('/') + 1;

  return (
    <span className="cli-path">
      <span className="cli-path-folder">{short.slice(0, cut)}</span>
      <span className="cli-path-file">{short.slice(cut)}</span>
    </span>
  );
};

const CliSource: FC<{ inUse: CliInUse }> = ({ inUse }) =>
  inUse.source === 'own' ? (
    <span className="cli-source">
      Yours, at <CliPath path={inUse.path} />
    </span>
  ) : (
    <span className="cli-source">{CLI_SOURCES[inUse.source]}</span>
  );

const CliOffers: FC<{ answer: CliCapabilities }> = ({ answer }) => {
  const label = useId();

  if (answer.status !== 'ready') return null;

  const offered = [...answer.capabilities.map((id) => CLI_OFFERS[id]), ...answer.others];

  if (!offered.length) return null;

  return (
    <span className="cli-offers" role="group" aria-labelledby={label}>
      <span id={label} className="cli-offers-label">
        Offers
      </span>
      {offered.map((offer) => (
        <span key={offer} className="badge">
          {offer}
        </span>
      ))}
    </span>
  );
};

export const VisorInUse: FC = () => {
  const tools = useQuery(installedToolsOptions);
  const visor = tools.data?.visor;

  if (tools.isPending) return <VisorInUseBones />;

  if (!visor) return null;

  const { inUse, capabilities: answer } = visor;
  const problem = inUse.problem ?? cliProblem(answer);

  return (
    <SettingsPanel
      title="Visor CLI"
      toolbar={
        <span className="settings-panel-count" data-setting-id="projects.cli">
          Visor CLI
        </span>
      }
    >
      <ul className="repository-list">
        <li className="cli-row" title={inUse.source === 'own' ? inUse.path : undefined}>
          <SquareTerminal size={16} aria-hidden="true" />
          <span className="cli-about">
            <span className="cli-title">
              <span className="cli-name">{cliName(answer)}</span>
              {answer.status === 'ready' && (
                <span className="cli-version">{answer.cli.version}</span>
              )}
            </span>
            <CliSource inUse={inUse} />
            <CliOffers answer={answer} />
          </span>
        </li>
      </ul>
      {problem && (
        <p className="notice notice-warning" role="status">
          {problem}
        </p>
      )}
    </SettingsPanel>
  );
};
