import type { ArtifactSummary } from '@visor/shared/chats/artifacts';
import { createContext, use } from 'react';

import type { OpenPages } from './open-pages';

export type ArtifactSelection = { id: string; version?: number };

type Artifacts = {
  ticketKey: string;
  artifacts: ArtifactSummary[];
  open: (selection: ArtifactSelection) => void;
  pages: OpenPages;
};

export const ArtifactsContext = createContext<Artifacts | undefined>(undefined);

export const useArtifacts = () => use(ArtifactsContext);

export const keepsVersion = (summary: ArtifactSummary | undefined, version?: number) =>
  summary !== undefined && (version === undefined || summary.versions.includes(version));
