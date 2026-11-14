import { Sentinel } from '../ui/Sentinel';

import './waiting.css';

/**
 * A camera's view before its first frame: Sentinel scanning, as the loader does, or what failed and
 * a way to try again. It's gone once the video shows, so the scan never runs beside the stream.
 */
export const Waiting = ({ error, onRetry }: { error?: string | undefined; onRetry: () => void }) =>
  error === undefined ? (
    <div className="camera-waiting" role="status" aria-label="Connecting">
      <Sentinel size={64} className="camera-scan" />
    </div>
  ) : (
    <div className="camera-waiting is-failed" role="status">
      <p>{error}</p>
      <button type="button" className="button" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
