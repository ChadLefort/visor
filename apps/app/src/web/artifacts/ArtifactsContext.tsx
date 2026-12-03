import { ARTIFACT_KIND_LABELS } from '@visor/shared/chats/artifacts';
import type { ArtifactSummary } from '@visor/shared/chats/artifacts';
import { Button } from '@visor/ui/controls/controls';
import type * as React from 'react';
import { createContext, use, useState } from 'react';

import { ArtifactViewer, KIND_ICONS } from './ArtifactViewer';

type Artifacts = { artifacts: ArtifactSummary[]; open: (id: string) => void };

const ArtifactsContext = createContext<Artifacts | undefined>(undefined);

export const ArtifactsProvider: React.FC<{
  ticketKey: string;
  artifacts: ArtifactSummary[];
  children: React.ReactNode;
}> = ({ ticketKey, artifacts, children }) => {
  const [selected, setSelected] = useState<{ id: string; version?: number }>();

  return (
    <ArtifactsContext value={{ artifacts, open: (id) => setSelected({ id }) }}>
      {children}
      <ArtifactViewer
        ticketKey={ticketKey}
        artifacts={artifacts}
        selected={selected}
        onSelect={setSelected}
        onClose={() => setSelected(undefined)}
      />
    </ArtifactsContext>
  );
};

const useArtifacts = () => use(ArtifactsContext);

export const ArtifactCard: React.FC<{ id: string; title: string; version?: number }> = ({
  id,
  title,
  version,
}) => {
  const artifacts = useArtifacts();
  const summary = artifacts?.artifacts.find((item) => item.id === id);
  const kind = summary?.kind ?? 'html';
  const Icon = KIND_ICONS[kind];

  return (
    <Button
      className="artifact-card"
      isDisabled={!summary}
      onPress={() => artifacts?.open(id)}
      aria-label={summary ? `Open ${title}` : `${title} (deleted)`}
    >
      <span className="artifact-card-icon" aria-hidden="true">
        <Icon size={20} />
      </span>
      <span className="artifact-card-text">
        <strong>{title}</strong>
        <span>
          {summary ? ARTIFACT_KIND_LABELS[kind] : 'Deleted'}
          {summary && version && version > 1 ? ` · version ${version}` : ''}
        </span>
      </span>
    </Button>
  );
};
