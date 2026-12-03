import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls/controls';
import { Download, Trash2 } from 'lucide-react';
import type { FC } from 'react';
import { Label, ProgressBar } from 'react-aria-components';

import './assets/editor.css';

import {
  useCopilotServer,
  useDownloadCopilotServer,
  useRemoveCopilotServer,
} from './copilot-server';

const DOWNLOAD_SIZE = 'about 100 MB';
const INSTALLED_SIZE = '140 MB';

const Remove: FC = () => {
  const remove = useRemoveCopilotServer();

  return (
    <div className="copilot-download">
      <span>Copilot language server · {INSTALLED_SIZE}</span>
      <Button
        className="button button-quiet"
        isDisabled={remove.isPending}
        onPress={() => remove.mutate()}
      >
        <Trash2 size={16} aria-hidden="true" />
        Remove
      </Button>
      {remove.error && <span role="alert">{errorText(remove.error)}</span>}
    </div>
  );
};

const megabytes = (bytes: number) => Math.round(bytes / 1_000_000);

const Progress: FC<{ received?: number; total?: number }> = ({ received = 0, total }) => (
  <ProgressBar
    className="copilot-download copilot-progress"
    value={received}
    maxValue={total ?? 1}
    isIndeterminate={!total}
    valueLabel={total ? `${megabytes(received)} of ${megabytes(total)} MB` : undefined}
  >
    {({ percentage, valueText, isIndeterminate }) => (
      <>
        <Label>Downloading Copilot’s language server…</Label>
        {valueText && <span>{valueText}</span>}
        <span className="copilot-progress-track" data-indeterminate={isIndeterminate || undefined}>
          <span style={{ width: `${isIndeterminate ? 100 : (percentage ?? 0)}%` }} />
        </span>
      </>
    )}
  </ProgressBar>
);

export const CopilotDownload: FC<{ offerDownload?: boolean }> = ({ offerDownload = true }) => {
  const server = useCopilotServer();
  const download = useDownloadCopilotServer();
  const state = server.data?.state;

  if (state === 'downloading') {
    return <Progress received={server.data?.received} total={server.data?.total} />;
  }

  if (state === 'ready' && server.data?.downloaded) return <Remove />;

  if (state !== 'missing' || !offerDownload) return null;

  return (
    <div className="copilot-download">
      <Button className="button button-quiet" onPress={() => download.mutate()}>
        <Download size={16} aria-hidden="true" />
        {server.data?.error ? 'Try the download again' : 'Download Copilot'}
      </Button>
      <span role={server.data?.error ? 'alert' : undefined}>
        {server.data?.error ?? `From GitHub, ${DOWNLOAD_SIZE}.`}
      </span>
    </div>
  );
};
