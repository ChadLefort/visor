import type { ArtifactSummary } from '@visor/shared/artifacts';
import { toolOutputText } from '@visor/shared/tool-output';
import { Button } from '@visor/ui/controls';
/* oxlint-disable react-doctor/only-export-components -- The call parser sits beside the context that uses it. */
import type * as React from 'react';
import { createContext, use, useState } from 'react';

import { ArtifactViewer, KIND_ICONS, KIND_LABELS } from './ArtifactViewer';

type Artifacts = { artifacts: ArtifactSummary[]; open: (id: string) => void };

const ArtifactsContext = createContext<Artifacts | undefined>(undefined);

/** The conversation's artifacts and its full-screen viewer, for cards in the chat and details. */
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

export const artifactFromCall = (output: string) => {
  const saved = /^Saved artifact "(.*)" \(id ([a-z0-9-]+), version (\d+)\)/.exec(
    toolOutputText(output),
  );

  return saved?.[1] && saved[2]
    ? { title: saved[1], id: saved[2], version: Number(saved[3]) }
    : undefined;
};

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
          {summary ? KIND_LABELS[kind] : 'Deleted'}
          {summary && version && version > 1 ? ` · version ${version}` : ''}
        </span>
      </span>
    </Button>
  );
};
