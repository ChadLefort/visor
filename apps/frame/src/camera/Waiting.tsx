import { Mascot } from '../ui/Mascot';

import './waiting.css';

/**
 * A camera's view before its first frame: the mascot scanning, as the loader does, or what failed and
 * a way to try again. It's gone once the video shows, so the scan never runs beside the stream.
 */
export const Waiting = ({ error, onRetry }: { error?: string | undefined; onRetry: () => void }) =>
  error === undefined ? (
    <div className="camera-waiting" role="status" aria-label="Connecting">
      <Mascot size={64} className="camera-scan" />
    </div>
  ) : (
    <div className="camera-waiting is-failed" role="status">
      <p>{error}</p>
      <button type="button" className="button" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
